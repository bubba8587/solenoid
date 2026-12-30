// [[A1]] visualGraphCalculator, [[components#The design system]], [[C26]], [[save-format#A save loses nothing quietly]], [[B18]] safeToShare, [[alert-node-alerts-hud#When it fires]], [[B11]], [[add-menu#Naming a placed node]], [[C25]] firstClassUnits, [[D86]], [[C23]] calcModes, [[B19]] spreadsheetHabits, [[B2]] webTryDesktopFull, [[components#The rules]]
import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

// ─── Source-scan enforcement for the grep-shaped rules (tree/decisions/) ───────────
// Two rules whose BEHAVIOUR was tested but whose COMPLETENESS was not — nothing
// failed when a NEW file forgot them, which is precisely the shape of every Origin incident. These scans close the completeness half the same way
// formulaPathIsGraphFree.test.ts closes [[C17]] shareImpl: statically, over the real source, so
// a new offender fails CI with the rule's name in the message.
//
// The scans are LINE-BASED with `//` comments stripped — crude but exactly as
// crude as the failure mode they guard (a new call site is a new line of code).

const SRC = path.resolve(__dirname, "../../src/graph");

const walkCache = new Map<string, string[]>();
function walk(dir: string): string[] {
  const hit = walkCache.get(dir);
  if (hit) return hit;
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      out.push(...walk(p));
    } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
      out.push(p);
    }
  }
  walkCache.set(dir, out);
  return out;
}

const lineCache = new Map<string, string[]>();
/** Source lines with `//` comments stripped (string-literal `//` is rare enough
 *  here that the simple strip is the right trade — the scans below match call
 *  syntax, which never lives in a string). */
function codeLines(file: string): string[] {
  let hit = lineCache.get(file);
  if (!hit) {
    hit = fs.readFileSync(file, "utf8").split("\n").map((l) => l.replace(/\/\/.*$/, ""));
    lineCache.set(file, hit);
  }
  return hit;
}

// Forward slashes always — path.relative uses "\" on Windows, but every SANCTIONED
// map below is keyed with "/", so a native-separator path never matches the sanction
// (the whole file passes only on a "/" OS otherwise).
const rel = (p: string) => path.relative(SRC, p).replace(/\\/g, "/");

// [[node-classes#Sockets]]
describe("[[B11]] maximalMerge — a file that retypes sockets in place must reconcile downstream", () => {
  // An in-place socket retype (swapping `port.socket` or calling
  // `MutableSocket.setType`) fires no connection event, so downstream Format
  // Controllers keep stale formats unless the file also drives
  // `retypeOutputCables` / `reconcileFcTypes` (or is part of the central
  // reconcile machinery that those passes ARE). The behaviour of the known
  // retypers is covered by fcReconcile.test.ts / noteFcPropagation.test.ts;
  // THIS is the completeness half — a brand-new retyping file that forgets the
  // reconciler fails here by name.
  const RECONCILER = /retypeOutputCables|reconcileFcTypes|settleWildcardTypes/;
  // Files sanctioned to retype WITHOUT referencing a reconciler directly, each
  // with the reason it is safe:
  const SANCTIONED: Record<string, string> = {
    "sockets.ts": "defines MutableSocket.setType — the primitive itself",
    "nodes/formatController.ts": "the FC's own sockets; retyped BY the fcReconcile pass (and at construction)",
    "nodes/control.ts": "syncOutputType returns `changed` — its component (CableSwitchNode.tsx) does the retype; ValueInputNode.setDataType likewise, its component (ValueInputNode.tsx) calls retypeOutputCables",
    "nodes/frame.ts": "SettleNode.setMode retypes its own INPUT socket per mode; its component (FrameNodes.tsx SettleComponent) calls reconcileTypesAfterEdit, and an input retype changes what the node ACCEPTS, not its output type — no downstream FC restale. GetColumn.setReadAs, SplitFrame.setColType and AddColumn.setAddAs swap sockets for frameEdit.ts, which calls retypeOutputCables / retypeInputCables",
    "nodes/composite.ts": "port adoption synced by its own pass; the end-of-process settle runs reconcileFcTypes (process.ts)",
    "nodes/date.ts": "DateTimeValue and Workdays swap their result socket in setOp; their components (DateNodes.tsx) call retypeOutputCables",
    "nodes/finance.ts": "ReturnsNode.setOp returns `outputChanged`; its component (ReturnsNode.tsx) calls retypeOutputCables",
    "nodes/quality.ts": "ExpectNode.settleFollowers retypes its Min and Max inputs, called by settleWildcardTypes itself, whose reconcileFcTypes drops the cables they no longer take; an input retype changes what the node accepts, not its output type",
  };

  it("every socket-retyping file references the reconciler (or is sanctioned, with a reason)", () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const lines = codeLines(file);
      const retypes = lines.some((l) => /\.socket\s*=\s*[^=]/.test(l) || /\.setType\(/.test(l) || /\.dataType\s*=\s*[^=]/.test(l));
      if (!retypes) continue;
      const r = rel(file);
      if (r in SANCTIONED) continue;
      const src = lines.join("\n");
      if (!RECONCILER.test(src)) offenders.push(r);
    }
    expect(
      offenders,
      `These files retype sockets in place but never reference retypeOutputCables/` +
      `reconcileFcTypes ([[B11]] maximalMerge): downstream FCs will keep stale formats. Call the ` +
      `reconciler, or add the file to SANCTIONED with the reason it is safe:\n  ` +
      offenders.join("\n  "),
    ).toEqual([]);
  });

  it("the sanctioned list stays honest — every entry still exists and still retypes", () => {
    for (const [r, why] of Object.entries(SANCTIONED)) {
      const file = path.join(SRC, r);
      expect(fs.existsSync(file), `${r} (sanctioned: ${why}) no longer exists — drop the entry`).toBe(true);
      const lines = codeLines(file);
      const retypes = lines.some((l) => /\.socket\s*=\s*[^=]/.test(l) || /\.setType\(/.test(l) || /\.dataType\s*=\s*[^=]/.test(l));
      expect(retypes, `${r} no longer retypes any socket — drop the stale sanction`).toBe(true);
    }
  });
});

describe("dateAmbiguitySurfaces — a value-carrying text→date conversion keeps #AMBIGUOUS!", () => {
  // `parseDate` answers three ways: a serial, `#AMBIGUOUS!` (a numeric date that could
  // read D/M or M/D), or NaN (not a date). `parseDateToSerial` is the back-compat wrapper
  // that FLATTENS the middle one into NaN — which every caller then renders as a blank.
  // That is how "02-03-2026" typed into List Input became an empty cell instead of the
  // question it is. A surface whose value can carry a SolError must call `parseDate`.
  //
  // Sanctioned callers are the ones that provably cannot see an ambiguous string (their
  // input is ISO-gated upstream) or cannot carry an error at all (a boolean predicate, a
  // UI seed). Each says which.
  // A CALL, not the declaration and not the re-export — dateSerial.ts owns both and is
  // not a caller. Plain string tests on purpose: the first two versions of this guard
  // used a generated regex whose escape was mangled into a control character, so it
  // matched nothing and passed forever. A guard that cannot fail is not a guard.
  const callsWrapper = (l: string): boolean =>
    l.includes("parseDateToSerial(")
    && !l.includes("function parseDateToSerial")
    && !l.trimStart().startsWith("import")
    && !l.trimStart().startsWith("export {");

  const SANCTIONED: Record<string, string> = {
    "nodes/dateSerial.ts": "noteDateSerial is gated on the ISO day and day-time shapes a note holds, never ambiguous",
    "nodes/annotation.ts": "returns number | null; an annotation date has no error channel",
    "components/TablePopup.tsx": "date-picker seed + CSV import, both best-effort UI with no error channel",
    "taskNotesApi.ts": "TaskNotes' API dates are machine ISO YYYY-MM-DD / ISO datetimes — never ambiguous; a malformed one is a blank cell (a cube column has no error channel)",
  };

  it("no new file flattens #AMBIGUOUS! away without a sanction", () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const lines = codeLines(file);
      if (!lines.some(callsWrapper)) continue;
      const r = rel(file);
      if (r in SANCTIONED) continue;
      offenders.push(r);
    }
    expect(
      offenders,
      `These files call parseDateToSerial, which silently turns #AMBIGUOUS! into a blank ` +
      `(dateAmbiguitySurfaces). Call parseDate and let the error through, or add the file ` +
      `to SANCTIONED with the reason it cannot see (or cannot report) an ambiguous date: ` +
      offenders.join("; "),
    ).toEqual([]);
  });

  it("the sanctioned list stays honest — every entry still exists and still calls it", () => {
    for (const [r, why] of Object.entries(SANCTIONED)) {
      const file = path.join(SRC, r);
      expect(fs.existsSync(file), `${r} (sanctioned: ${why}) no longer exists — drop the entry`).toBe(true);
      const calls = codeLines(file).some(callsWrapper);
      expect(calls, `${r} no longer calls parseDateToSerial — drop the stale sanction`).toBe(true);
    }
  });
});

// [[node-classes#Reading inputs]]
describe("[[C25]] firstClassUnits — a node file that runs the dimension algebra declares unitAware", () => {
  // The unit-blind boundary strips `UnitCell` tags from every input UNLESS the
  // node declares `unitAware = true` (coerceInputs). So a node that calls the
  // per-cell algebra — isUnitCell / dimOf / magnitudeOf / the *Units combinators
  // / broadcastUnit — without the flag never sees a tag: the algebra silently
  // no-ops on display magnitudes. The BEHAVIOUR is covered by unitCoercion.test;
  // THIS is the completeness half ([[C25]] firstClassUnits): a new algebra
  // node whose file forgets the flag fails here by name.
  //
  // Deliberately EXCLUDED from the consuming set: the matrix-unit family
  // (matrixUnitOf / withMatrixUnit / carryMatrixUnit / sharedMatrixUnit). A unitGranularity
  // matrix unit tags the OUTER array of a bare-number grid, so it survives the
  // unit-blind strip (the core's strip_unit_cells returns the same reference when no CELL is
  // tagged) — a unit-blind node carrying it through a reshape is correct, not a
  // violation (stats.ts's grid interpolation is the live example).
  const CONSUMES = /\b(?:isUnitCell|dimOf|magnitudeOf|arithmeticCell)\s*\(/;
  // Files sanctioned to call the algebra WITHOUT declaring, with the reason:
  const SANCTIONED: Record<string, string> = {
    "nodes/scriptCoerce.ts": "Script is unit-blind by design; isUnitCell here unwraps CUBE cells (which ride inside the whole CubeValue, past the boundary strip) to magnitudes for the script",
  };
  const NODE_DIRS = ["nodes", "packs"].map((d) => path.join(SRC, d));

  it("every algebra-calling node file declares unitAware = true (or is sanctioned, with a reason)", () => {
    const offenders: string[] = [];
    for (const dir of NODE_DIRS) {
      for (const file of walk(dir)) {
        const lines = codeLines(file);
        if (!lines.some((l) => CONSUMES.test(l))) continue;
        const r = rel(file);
        if (r in SANCTIONED) continue;
        if (!/unitAware\s*=\s*true/.test(lines.join("\n"))) offenders.push(r);
      }
    }
    expect(
      offenders,
      `These node files call the per-cell unit algebra but never declare ` +
      `unitAware = true ([[C25]] firstClassUnits): the unit-blind boundary strips the tags before ` +
      `data() runs, so the algebra silently no-ops. Declare the flag on the ` +
      `algebra-running class, or add the file to SANCTIONED with the reason:\n  ` +
      offenders.join("\n  "),
    ).toEqual([]);
  });

  it("the sanctioned list stays honest — every entry still exists, still calls the algebra, still doesn't declare", () => {
    for (const [r, why] of Object.entries(SANCTIONED)) {
      const file = path.join(SRC, r);
      expect(fs.existsSync(file), `${r} (sanctioned: ${why}) no longer exists — drop the entry`).toBe(true);
      const lines = codeLines(file);
      expect(lines.some((l) => CONSUMES.test(l)), `${r} no longer calls the algebra — drop the stale sanction`).toBe(true);
      expect(/unitAware\s*=\s*true/.test(lines.join("\n")), `${r} now declares unitAware itself — drop the redundant sanction`).toBe(false);
    }
  });
});

// [[node-classes#Formula registrations and op modules]]
describe("[[C26]] opArgDistinct — OP pickers bind `op`, ARG pickers never do", () => {
  // OP and ARG are two components each, not one component with a flag (DESIGN.md § Op
  // pickers). OpSelect / OpToggle / OpCycle is the family's op picker and binds the node's `op`
  // (directly, or a binding renamed via useNodeField(node, "op")), whose values are the
  // NODE_OPS ops. ArgSelect / SegToggle picks a parameter and binds a field with its own
  // name (side, order, agg, view, a per-row `c.op` on a criterion) — never the node's
  // own `op`. nodeOps.test.ts checks the class side (an `op` field ⇔ a NODE_OPS
  // family); this checks the component side, where a misuse is still visible as text.
  // A new general-purpose picker component must be added to one of the two lists.
  const OP_PICKERS = ["<OpSelect", "<OpToggle", "<OpCycle"];
  const ARG_PICKERS = ["<ArgSelect", "<SegToggle"];

  /** From the tag open, the text through its closing "/>" at brace depth 0
   *  (props contain arrow functions, so a plain [^>]* scan would stop early). */
  function pickerTag(src: string, start: number): string | null {
    let depth = 0;
    for (let i = start; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (depth === 0 && c === "/" && src[i + 1] === ">") return src.slice(start, i + 2);
    }
    return null;
  }
  /** The expression inside value={…}, brace-aware. */
  function valueExpr(tag: string): string | null {
    const m = /value=\{/.exec(tag);
    if (!m) return null;
    let depth = 1;
    const start = m.index + m[0].length;
    for (let i = start; i < tag.length; i++) {
      if (tag[i] === "{") depth++;
      else if (tag[i] === "}" && --depth === 0) return tag.slice(start, i).trim();
    }
    return null;
  }
  /** Whether `expr` is the node's own `op`: the field itself, `data.op`, or a local
   *  bound by useNodeField(…, "op") / useState(data.op). A per-row `c.op` is not. */
  function bindsOwnOp(src: string, expr: string): boolean {
    if (expr === "op" || expr === "data.op" || expr === "node.op") return true;
    if (!/^[A-Za-z_$][\w$]*$/.test(expr)) return false;
    return new RegExp(`const\\s*\\[\\s*${expr}\\b[^\\]]*\\]\\s*=\\s*(?:useNodeField\\([^,]+,\\s*"op"|useState[^(]*\\(\\s*data\\.op\\b)`).test(src);
  }
  function eachTag(pickers: string[], fn: (where: string, tag: string, src: string) => void) {
    for (const file of walk(path.join(SRC, "components"))) {
      const src = fs.readFileSync(file, "utf8");
      for (const picker of pickers) {
        let idx = -1;
        while ((idx = src.indexOf(picker, idx + 1)) !== -1) {
          const tag = pickerTag(src, idx);
          const line = src.slice(0, idx).split("\n").length;
          fn(`${rel(file)}:${line} ${picker.slice(1)}`, tag ?? "", src);
        }
      }
    }
  }

  it("every OpSelect / OpToggle binds the node's own `op`", () => {
    const offenders: string[] = [];
    eachTag(OP_PICKERS, (where, tag, src) => {
      const expr = tag ? valueExpr(tag) : null;
      if (!expr) { offenders.push(`${where} (no value= prop)`); return; }
      if (!bindsOwnOp(src, expr)) offenders.push(`${where} (binds \`${expr}\`)`);
    });
    expect(
      offenders,
      `An OP picker must bind the node's \`op\` (the family's NODE_OPS ops). If this control ` +
      `picks a parameter of the node's one function, it is an ARGUMENT: store it under its ` +
      `own name and use ArgSelect / SegToggle:\n  ` + offenders.join("\n  "),
    ).toEqual([]);
  });

  it("no ArgSelect / SegToggle binds the node's own `op`", () => {
    const offenders: string[] = [];
    eachTag(ARG_PICKERS, (where, tag, src) => {
      const expr = tag ? valueExpr(tag) : null;
      if (expr && bindsOwnOp(src, expr)) offenders.push(`${where} (binds \`${expr}\`)`);
    });
    expect(
      offenders,
      `An ARGUMENT picker bound to the node's \`op\`: either the values are ops (use ` +
      `OpSelect / OpToggle and declare the family in NODE_OPS) or the field is misnamed ` +
      `(rename it — side, order, agg, view):\n  ` + offenders.join("\n  "),
    ).toEqual([]);
  });
});

describe("[[save-format#A save loses nothing quietly]] — the text form carries every SavedGraph field, both directions", () => {
  // serializeGraph() returns readTextForm(writeTextForm(raw)) — the text form is
  // the NARROW WAIST of the save path, so a SavedGraph field that either
  // direction omits is deleted from EVERY save, and autosave then writes the
  // lossy result over the good copy. This happened: `comments` and
  // `reportPalette` were built by buildRawSavedGraph and silently dropped by the
  // round trip from their ship date until 2026-07-06. The scan: every field
  // declared on the SavedGraph interface must be named in BOTH writeTextForm and
  // readTextForm.
  it("every SavedGraph interface field appears in writeTextForm AND readTextForm", () => {
    const persistence = fs.readFileSync(path.join(SRC, "persistence.ts"), "utf8");
    const iface = /export interface SavedGraph extends SideTables \{([\s\S]*?)\n\}/.exec(persistence);
    expect(iface, "SavedGraph interface not found in persistence.ts").toBeTruthy();
    const sideTables = /export interface SideTables \{([\s\S]*?)\n\}/.exec(fs.readFileSync(path.join(SRC, "savedNodeBody.ts"), "utf8"));
    expect(sideTables, "SideTables interface not found in savedNodeBody.ts").toBeTruthy();
    const fields = [...(iface![1] + sideTables![1]).matchAll(/^\s{2}(\w+)\??:/gm)].map((m) => m[1]);
    expect(fields.length).toBeGreaterThanOrEqual(10); // parser sanity — the interface has ~12 fields
    // `v` is the version gate, checked structurally by its own dedicated lines
    // (too short a name to grep for honestly).
    const SKIP = new Set(["v"]);

    // The text form is written and read on the core (`text_form.rs`).
    const text = fs.readFileSync(path.join(SRC, "../../crates/solenoid-graph/src/text_form.rs"), "utf8").split("\n");
    const fnStart = (name: string) => text.findIndex((l) => l.startsWith(`pub fn ${name}(`));
    const nextFn = (from: number) => {
      const i = text.findIndex((l, idx) => idx > from && /^(pub )?(fn|enum|struct|const) /.test(l));
      return i === -1 ? text.length : i;
    };
    const wStart = fnStart("write"), rStart = fnStart("read");
    expect(wStart, "text_form::write not found").toBeGreaterThanOrEqual(0);
    expect(rStart, "text_form::read not found").toBeGreaterThanOrEqual(0);
    const writeBody = text.slice(wStart, nextFn(wStart)).join("\n");
    const readBody = text.slice(rStart, nextFn(rStart)).join("\n");

    const missing: string[] = [];
    for (const f of fields) {
      if (SKIP.has(f)) continue;
      const re = new RegExp(`\\b${f}\\b`);
      if (!re.test(writeBody)) missing.push(`${f} (not written by text_form::write)`);
      if (!re.test(readBody)) missing.push(`${f} (not read by text_form::read)`);
    }
    expect(
      missing,
      `SavedGraph fields the text-form narrow waist drops ([[save-format#A save loses nothing quietly]]) — the field ` +
      `will silently vanish from every save until both directions carry it:\n  ` +
      missing.join("\n  "),
    ).toEqual([]);
  });
});

describe("[[save-format#A save loses nothing quietly]] — class names are load-bearing: keepNames stays in both bundler configs", () => {
  // `constructor.name` is not a label here — it is the TYPE written into every
  // save (persistence.ts), the ctor-registry key that loads resolve through, and
  // a dispatch key (the graph core's SEES_ERRORS and LAZY_FRAME_NODES, groupCollapse, pinStore…). A build without
  // keepNames mangles class names, so production saves carry one-letter types
  // (permanent corruption) and error-sink dispatch silently stops matching —
  // while dev and tests, which do not minify, stay green.
  it("production bundler configs declare keepNames", () => {
    for (const cfg of ["vite.config.ts", "scripts/run-graph.vite.config.ts"]) {
      const src = fs.readFileSync(path.resolve(SRC, "../..", cfg), "utf8");
      expect(/keepNames:\s*true/.test(src), `${cfg} lost keepNames — class-name dispatch and save types break in production only`).toBe(true);
    }
  });
});

// [[node-classes#Sockets]], [[components#The rules]]
describe("[[B11]] maximalMerge — a node class reconciles on the editor that owns it", () => {
  // The active editor is the surface on screen; a main-graph node behind an open drill-in isn't in it.
  it("no nodes/packs file reads getActiveEditor / getActiveView (use getOwningEditor / getOwningView)", () => {
    const offenders: string[] = [];
    for (const dir of ["nodes", "packs"].map((d) => path.join(SRC, d))) {
      for (const file of walk(dir)) {
        if (codeLines(file).some((l) => /\bgetActive(?:Editor|View)\b/.test(l))) offenders.push(rel(file));
      }
    }
    expect(offenders).toEqual([]);
  });

  // tree/specs/floors/components.md rule 10: a card acts on its own graph; only chrome reads the surface on screen.
  it("no component reads getActiveEditor / getActiveView except the chrome that acts on the surface on screen", () => {
    const CHROME = new Set([
      "CableInspector.tsx", "ConnectionDialog.tsx", "FieldResizeGrip.tsx", "InspectorPanel.tsx",
      "IsolateEndpoints.tsx", "Minimap.tsx", "PinLayer.tsx", "SelectionActionsBar.tsx",
    ]);
    const offenders: string[] = [];
    for (const file of walk(path.join(SRC, "components"))) {
      if (CHROME.has(path.basename(file))) continue;
      if (codeLines(file).some((l) => /\bgetActive(?:Editor|View)\b/.test(l))) offenders.push(rel(file));
    }
    expect(offenders).toEqual([]);
  });
});

// [[node-classes#Reading inputs]]
describe("[[D86]] blankRoles — a wired blank never falls back to a literal or default", () => {
  // `inputs.x?.[0] ?? fallback` hides a wired null behind the fallback. Test connection presence
  // (readInput, or inputs.x?.length) instead. `?? null` / `?? []` only normalize an absent cable.
  const PATTERN = /\binputs(?:\.\w+|\[[^\]]+\])\?\.\[0\]\s*\?\?\s*([^\s,;)]+)/g;
  // A closing bracket after it belongs to the enclosing argument list (`callCore("X", [a?.[0] ?? []])`).
  const NEUTRAL = /^(?:null|undefined|\[\]|"")\]*$/;
  const SANCTIONED: Record<string, string> = {
    "nodes/composite.ts::driverMarker?.defaultValue": "goal seek's starting guess, not a value: a wired blank seeds from the default",
  };
  // Keyed `file::fallback`, so a sanction covers one read, never a whole file.
  const hits = (file: string) => codeLines(file).flatMap((l) =>
    [...l.matchAll(PATTERN)].filter((m) => !NEUTRAL.test(m[1])).map((m) => `${rel(file)}::${m[1]}`));
  it("no nodes/packs file reads a cable as `?.[0] ?? <fallback>` (or is sanctioned, with a reason)", () => {
    const offenders: string[] = [];
    for (const dir of ["nodes", "packs"].map((d) => path.join(SRC, d))) {
      for (const file of walk(dir)) {
        for (const h of hits(file)) if (!(h in SANCTIONED)) offenders.push(h);
      }
    }
    expect(offenders, `A wired blank falls back here ([[D86]] blankRoles); use readInput:\n  ${offenders.join("\n  ")}`).toEqual([]);
  });
  it("the sanctioned list stays honest", () => {
    for (const [key, why] of Object.entries(SANCTIONED)) {
      const file = path.join(SRC, key.split("::")[0]);
      expect(fs.existsSync(file), `${key} (sanctioned: ${why}) no longer exists — drop the entry`).toBe(true);
      expect(hits(file), `${key} no longer falls back — drop the stale sanction`).toContain(key);
    }
  });
});

// [[node-classes#Reading inputs]]
describe("[[C23]] calcModes — a volatile data() freezes its roll on getRecalcGen()", () => {
  // Math.random() called bare in data() re-rolls on EVERY recompute pass — any
  // unrelated edit anywhere silently changes the value, F9 stops being the
  // thing that controls re-rolling, and a Monte Carlo built on it is
  // non-reproducible. The random cards draw in their Rust bodies, which the
  // engine holds for the recalc generation (graph-core.md § Direct calls); a
  // TS draw caches against the generation the same way.
  const SANCTIONED: Record<string, string> = {
    "nodes/composite.ts": "generates port/scenario IDS at author time, not values in data()",
  };
  it("every nodes/packs file calling Math.random references getRecalcGen (or is sanctioned, with a reason)", () => {
    const offenders: string[] = [];
    for (const dir of ["nodes", "packs"].map((d) => path.join(SRC, d))) {
      for (const file of walk(dir)) {
        const lines = codeLines(file);
        if (!lines.some((l) => /\bMath\.random\(/.test(l))) continue;
        const r = rel(file);
        if (r in SANCTIONED) continue;
        if (!/getRecalcGen/.test(lines.join("\n"))) offenders.push(r);
      }
    }
    expect(
      offenders,
      `These node files call Math.random() without freezing on getRecalcGen() ` +
      `([[C23]] calcModes): the value silently re-rolls on every recompute pass. Cache the ` +
      `draw against the recalc generation, or add to SANCTIONED with the reason:\n  ` +
      offenders.join("\n  "),
    ).toEqual([]);
  });
  it("the sanctioned list stays honest", () => {
    for (const [r, why] of Object.entries(SANCTIONED)) {
      const file = path.join(SRC, r);
      expect(fs.existsSync(file), `${r} (sanctioned: ${why}) no longer exists — drop the entry`).toBe(true);
      const lines = codeLines(file);
      expect(lines.some((l) => /\bMath\.random\(/.test(l)), `${r} no longer calls Math.random — drop the stale sanction`).toBe(true);
    }
  });
});

// [[node-classes#Reading inputs]]
describe("[[B18]] safeToShare — data() never touches disk", () => {
  // A sink's data() caches for preview ONLY; the write lives in run(), fired by
  // the node's Run button. The two existing sink families are pinned by their
  // own suites, but a NEW sink whose data() writes was uncaught until its own
  // test existed ([[B18]] safeToShare's closed gap): this brace-matches
  // every data() body in nodes/ + packs/ and refuses the write APIs — and
  // `this.run(`, the indirect spelling of the same mistake.
  const WRITE_APIS = ["writeTextFilePath", "pickSaveFilePath", "writeDocumentToVault", "obsidianWrite"];

  /** Index just past the matching close for the opener at src[i] ("(" or "{"),
   *  skipping strings, template literals (incl. nested `${…}`) and comments.
   *  -1 if unbalanced. */
  function matchDelim(src: string, i: number): number {
    const open = src[i];
    const close = open === "(" ? ")" : "}";
    let depth = 0;
    while (i < src.length) {
      const c = src[i];
      if (c === '"' || c === "'" || c === "`") { i = skipString(src, i); continue; }
      if (c === "/" && src[i + 1] === "/") { i = src.indexOf("\n", i); if (i < 0) return -1; continue; }
      if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i); if (e < 0) return -1; i = e + 2; continue; }
      if (c === open) depth++;
      else if (c === close && --depth === 0) return i + 1;
      i++;
    }
    return -1;
  }
  function skipString(src: string, i: number): number {
    const q = src[i];
    i++;
    while (i < src.length) {
      if (src[i] === "\\") { i += 2; continue; }
      if (src[i] === q) return i + 1;
      if (q === "`" && src[i] === "$" && src[i + 1] === "{") { i = matchDelim(src, i + 1); if (i < 0) return src.length; continue; }
      i++;
    }
    return i;
  }

  /** Every data() METHOD body in the file. The body "{" is the first one after
   *  the argument list at paren AND angle depth 0 — a return-type annotation
   *  (`: Promise<{ … }>`) keeps its braces inside the generic's angles. */
  function dataBodies(src: string): { line: number; body: string }[] {
    const out: { line: number; body: string }[] = [];
    const re = /(?<![.\w$])data\s*\(/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const argOpen = m.index + m[0].length - 1;
      const argClose = matchDelim(src, argOpen);
      if (argClose < 0) continue;
      let i = argClose, angle = 0, paren = 0, bodyStart = -1;
      while (i < src.length) {
        const c = src[i];
        if (c === ";") break; // an interface/type signature — no body
        if (c === "<") angle++;
        else if (c === ">" && src[i - 1] !== "=") angle--;
        else if (c === "(") paren++;
        else if (c === ")") paren--;
        else if (c === "{" && angle === 0 && paren === 0) { bodyStart = i; break; }
        i++;
      }
      if (bodyStart < 0) continue;
      const bodyEnd = matchDelim(src, bodyStart);
      if (bodyEnd < 0) continue;
      out.push({ line: src.slice(0, m.index).split("\n").length, body: src.slice(bodyStart, bodyEnd) });
    }
    return out;
  }

  it("no data() body in nodes/packs references a write API (or this.run)", () => {
    const offenders: string[] = [];
    let bodies = 0;
    for (const dir of ["nodes", "packs"].map((d) => path.join(SRC, d))) {
      for (const file of walk(dir)) {
        const src = fs.readFileSync(file, "utf8");
        // `this.run(` is the indirect spelling of the same mistake — but only
        // where run() IS the effect method, i.e. in a file that touches a
        // write API at all. (The live-connection Imports have a private
        // fetching helper also named run(); reads from data() are their job.)
        const writesDisk = WRITE_APIS.some((api) => src.includes(api));
        for (const { line, body } of dataBodies(src)) {
          bodies++;
          for (const api of WRITE_APIS) {
            if (body.includes(api)) offenders.push(`${rel(file)}:${line} (references ${api})`);
          }
          if (writesDisk && /\bthis\s*\.\s*run\s*\(/.test(body)) offenders.push(`${rel(file)}:${line} (calls this.run())`);
        }
      }
    }
    // Extraction self-check: the sweep really is walking the node classes — a
    // regex rot that finds nothing would otherwise pass silently.
    expect(bodies).toBeGreaterThan(250);
    expect(
      offenders,
      `These data() bodies touch a write API ([[B18]] safeToShare): data() caches for ` +
      `preview only — the effect belongs in run(), behind the Run button:\n  ` +
      offenders.join("\n  "),
    ).toEqual([]);
  });

  it("the write-API list stays honest — every name still appears in the walked tree", () => {
    // A renamed/added disk API must fail HERE (update WRITE_APIS), not silently
    // fall out of the sweep. The names live in the sink families' imports/run().
    const all = ["nodes", "packs"].flatMap((d) => walk(path.join(SRC, d))).map((f) => fs.readFileSync(f, "utf8")).join("\n");
    const missing = WRITE_APIS.filter((api) => !all.includes(api));
    expect(missing, "WRITE_APIS entries no longer referenced anywhere in nodes/packs — rename?").toEqual([]);
  });
});

// [[node-classes#Reading inputs]]
describe("[[alert-node-alerts-hud#When it fires]] — an outward effect from data() gates on isGraphRebuilding()", () => {
  // The post-load recompute runs INSIDE the rebuild scope, so an alert/notice
  // fired from data() without the gate replays its whole backlog on every
  // document open, doc switch and rollback (the audit-2026-07-05 class: a
  // closed composite's interval kept firing full recomputes forever).
  it("every nodes/packs file firing an alert references isGraphRebuilding", () => {
    const offenders: string[] = [];
    for (const dir of ["nodes", "packs"].map((d) => path.join(SRC, d))) {
      for (const file of walk(dir)) {
        const lines = codeLines(file);
        if (!lines.some((l) => /\b(?:fireAlert|restateAlert)\(/.test(l))) continue;
        if (!/isGraphRebuilding/.test(lines.join("\n"))) offenders.push(rel(file));
      }
    }
    expect(
      offenders,
      `These node files fire alerts without the isGraphRebuilding() gate ` +
      `([[alert-node-alerts-hud#When it fires]]): every document load will replay the alert backlog:\n  ` +
      offenders.join("\n  "),
    ).toEqual([]);
  });
});

describe("[[save-format#A save loses nothing quietly]] — every documentStore verb that swaps the canvas captures first and guards the rebuild", () => {
  // [[per-doc-autosave-persistence#Swapping documents]]
  const SANCTIONED: Record<string, string> = {
    restore: "startup — no live graph exists to capture yet; the refused-doc fallback (audit 20p) is its own guard",
    reloadCurrent: "captureCurrent() carries the rebuild guard internally; the verb's own gate is loadRevealStore.isActive()",
    remove: "DELIBERATELY no capture — the doc is going away; capturing would write the dying edits somewhere. Still guards the rebuild (21p)",
    removeFolder: "as remove: every document under the folder is going away, the open one included. Still guards the rebuild",
    takeEdit: "no swap: the same document stays open and takes an edit worked out from its own capture. Its one caller captures just before and starts over when that differs (agentTools.test.ts)",
  };
  /** Sanctioned for the capture alone: each still turns away while a graph is being rebuilt. */
  const STILL_GUARDED = ["remove", "removeFolder", "takeEdit"];

  it("swap verbs capture + guard (or are sanctioned, with a reason)", () => {
    const src = fs.readFileSync(path.join(SRC, "documentStore.ts"), "utf8").split("\n");
    const start = src.findIndex((l) => l.startsWith("export const documentStore"));
    expect(start).toBeGreaterThanOrEqual(0);
    const end = src.findIndex((l, i) => i > start && l === "};");
    // Split the object literal into method bodies at 2-space indentation.
    const methodStarts: Array<{ name: string; line: number }> = [];
    for (let i = start + 1; i < end; i++) {
      const m = /^  (?:async )?(\w+)\(/.exec(src[i]);
      if (m) methodStarts.push({ name: m[1], line: i });
    }
    expect(methodStarts.length).toBeGreaterThan(8); // parser sanity
    const offenders: string[] = [];
    for (let k = 0; k < methodStarts.length; k++) {
      const { name, line } = methodStarts[k];
      const bodyEnd = k + 1 < methodStarts.length ? methodStarts[k + 1].line : end;
      const body = src.slice(line, bodyEnd).join("\n");
      if (!/loadGraph\(|showCurrent/.test(body)) continue;
      if (STILL_GUARDED.includes(name) && !/isGraphRebuilding/.test(body)) offenders.push(`${name} (no isGraphRebuilding guard — races a load, audit 21p)`);
      if (name in SANCTIONED) continue;
      // Top-level and unconditional, and a failed capture stays on the document: duplicate once captured only when copying the current doc, and duplicating another one dropped the outgoing edits.
      if (!/^    if \(!this\.captureCurrent\(\)\) return;$/m.test(body)) offenders.push(`${name} (no unconditional captureCurrent — outgoing edits discarded)`);
      if (!/isGraphRebuilding/.test(body)) offenders.push(`${name} (no isGraphRebuilding guard — races a load, audit 21p)`);
    }
    expect(
      offenders,
      `documentStore verbs that swap the canvas without the discipline ([[save-format#A save loses nothing quietly]]):\n  ` +
      offenders.join("\n  "),
    ).toEqual([]);
  });

  it("the sanctioned list stays honest — every entry is still a real method that loads", () => {
    const src = fs.readFileSync(path.join(SRC, "documentStore.ts"), "utf8");
    for (const [name, why] of Object.entries(SANCTIONED)) {
      expect(new RegExp(`^  (?:async )?${name}\\(`, "m").test(src), `${name} (sanctioned: ${why}) is no longer a store method — drop the entry`).toBe(true);
    }
  });
});

describe("components never call node.data() ([[components#The rules]])", () => {
  it("no component source calls .data(", () => {
    const offenders: string[] = [];
    // The components floor: components/, flow/ and the top-level .tsx chrome.
    const floor = [
      ...walk(path.join(SRC, "components")),
      ...walk(path.join(SRC, "flow")).filter((f) => f.endsWith(".tsx")),
      ...fs.readdirSync(SRC).filter((f) => f.endsWith(".tsx")).map((f) => path.join(SRC, f)),
    ];
    for (const file of floor) {
      const hits = codeLines(file)
        .map((l, i) => ({ l, i }))
        .filter(({ l }) => /\.data\(/.test(l));
      for (const { i } of hits) offenders.push(`${rel(file)}:${i + 1}`);
    }
    expect(
      offenders,
      `Components must not call node.data() ([[components#The rules]]) — extract a pure helper ` +
      `(the input boundary assumes engine-driven calls):\n  ` + offenders.join("\n  "),
    ).toEqual([]);
  });
});

describe("SSOT — input-cable pruning goes through dropInputCables", () => {
  // [[input-cable-pruning#Who must use it]]
  const SANCTIONED: Record<string, string> = {
    "components/cablePrune.ts": "the helper itself",
    "nodes/composite.ts": "restoreInternal tears down the WHOLE internal graph before re-hydrating (undo restore) — a full clear, not an input-key prune",
    "components/ConnectionDialog.tsx": "deletes ONE user-selected cable (and its edit-replace predecessor) — not an input-key prune",
    "components/shapeMode.ts": "the List↔Grid switch (Interpolate, Smooth, Convolve, Integrate) swaps the ENTIRE socket set — prunes both directions (inputs AND outputs)",
    "components/expressionEdit.ts": "the Equation prune covers both directions (a variable owns an OUTPUT socket too); Expression/LAMBDA already use the helper",
  };

  it("no component or node class hand-rolls an input-cable pruning loop (use dropInputCables)", () => {
    const offenders: string[] = [];
    const roots = ["components", "nodes", "packs"].map((d) => path.join(SRC, d));
    for (const root of roots) {
      if (!fs.existsSync(root)) continue;
      for (const file of walk(root)) {
        const lines = codeLines(file);
        if (!lines.some((l) => /\.removeConnection\(/.test(l))) continue;
        const r = rel(file);
        if (r in SANCTIONED) continue;
        offenders.push(r);
      }
    }
    expect(
      offenders,
      `These files call editor.removeConnection directly — the input-key ` +
      `pruning loop lives in cablePrune.ts (dropInputCables). Use it, or add the ` +
      `file to SANCTIONED with the reason its shape is genuinely different:\n  ` +
      offenders.join("\n  "),
    ).toEqual([]);
  });

  it("the sanctioned list stays honest — every entry still exists and still removes connections", () => {
    for (const [r, why] of Object.entries(SANCTIONED)) {
      const file = path.join(SRC, r);
      expect(fs.existsSync(file), `${r} (sanctioned: ${why}) no longer exists — drop the entry`).toBe(true);
      const lines = codeLines(file);
      expect(
        lines.some((l) => /\.removeConnection\(/.test(l)),
        `${r} no longer calls removeConnection — drop the stale sanction`,
      ).toBe(true);
    }
  });
});

describe("[[A1]] visualGraphCalculator — every node-keyed store registers with nodeStoreRegistry", () => {
  // [[stores#The rules]]
  const SANCTIONED: Record<string, string> = {
    "nodeStoreRegistry.ts": "the registry itself",
    "documentStore.ts": "document-level (docs, slots, autosave) — not node-keyed",
    "documentStoreCore.ts": "documentStore's pure transform half",
    "docMetaStore.ts": "per-document metadata",
    "saveTimeStore.ts": "the save-clock read seam (provider injected by documentStore) — not node-keyed",
    "calcModeStore.ts": "per-document calc mode",
    "settingsStore.ts": "app settings",
    "apiKeyStore.ts": "the AI key (settings)",
    "shortcutsStore.ts": "keyboard-shortcut prefs",
    "addMenuStore.ts": "Add-menu UI state",
    "paletteStore.ts": "command-palette UI state",
    "outlineStore.ts": "Navigator open/closed UI state",
    "recentDocsStore.ts": "this device's recent document ids (a pref)",
    "mobileMenuStore.ts": "mobile sheet UI state",
    "helpDialogStore.ts": "dialog open/closed",
    "confirmStore.ts": "dialog open/closed",
    "connectionDialogStore.ts": "dialog request state (transient)",
    "noticeStore.ts": "toast queue (self-expiring)",
    "computeOverlayStore.ts": "compute-progress overlay (transient)",
    "presentationStore.ts": "presenter-mode UI state",
    "frStore.ts": "Function Reference overlay (transient open state)",
    "inspectorStore.ts": "Node inspector panel (transient open state + dock class)",
    "gridSnapStore.ts": "canvas snap pref",
    "semanticZoomStore.ts": "canvas zoom band (derived per frame)",
    "touchSelectStore.ts": "touch selection mode toggle",
    "cableFlourishStore.ts": "global cable render toggle",
    "cableFlowStore.ts": "global cable flow-animation toggle",
    "chartPopupStore.ts": "ONE transient open-popup id, not a per-node map",
    "cubePopupStore.ts": "ONE transient open-popup id, not a per-node map",
    "tablePopupStore.ts": "ONE transient open-popup id, not a per-node map",
    "formulaPopupStore.ts": "ONE transient open-popup id, not a per-node map",
    "scriptPopupStore.ts": "ONE transient open-popup id, not a per-node map",
    "pivotEditorStore.ts": "ONE transient open-editor id, not a per-node map",
    "solverLimitsStore.ts": "ONE transient open-popup card, not a per-node map",
    "controlsEditorStore.ts": "ONE transient open-popup card, not a per-node map",
    "queueRulesStore.ts": "ONE transient open-popup card, not a per-node map",
    "inventoryRulesStore.ts": "ONE transient open-popup card, not a per-node map",
    "tableColumnsStore.ts": "ONE transient open-popup card, not a per-node map",
    "categorizeEditorStore.ts": "ONE transient open sorter, not a per-node map",
    "elementPickerStore.ts": "ONE transient open-picker id, not a per-node map",
    "filePickerStore.ts": "ONE transient open file picker, not a per-node map",
    "compositeEditorStore.ts": "ONE transient open-drill-in id, not a per-node map",
  };

  it("every *Store*.ts references registerNodeForget (or is sanctioned, with a reason)", () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const base = rel(file);
      if (!/Store[A-Za-z]*\.ts$/.test(base) || base.includes("/")) continue; // top-level stores
      if (base in SANCTIONED) continue;
      const src = fs.readFileSync(file, "utf8");
      if (!/registerNodeForget/.test(src)) offenders.push(base);
    }
    expect(
      offenders,
      `These stores hold state but never register with nodeStoreRegistry ` +
      `([[A1]] visualGraphCalculator): a deleted node's entries linger and a rebuild misses them. ` +
      `registerNodeForget(+All), or add the store to SANCTIONED with the reason ` +
      `it is not node-keyed:\n  ` + offenders.join("\n  "),
    ).toEqual([]);
  });

  it("every registrant also registers the bulk reset (forgetAll)", () => {
    // [[graph-load-teardown-performance#Teardown]]
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const base = rel(file);
      if (base === "nodeStoreRegistry.ts" || base.includes("/")) continue;
      const src = fs.readFileSync(file, "utf8");
      if (/registerNodeForget\(/.test(src) && !/registerNodeForgetAll\(/.test(src)) offenders.push(base);
    }
    expect(
      offenders,
      `These stores register forget but not forgetAll ([[A1]] visualGraphCalculator) — the rebuild ` +
      `bulk reset misses them:\n  ` + offenders.join("\n  "),
    ).toEqual([]);
  });

  it("the sanctioned list stays honest — every entry exists and stays unregistered", () => {
    for (const [base, why] of Object.entries(SANCTIONED)) {
      const file = path.join(SRC, base);
      expect(fs.existsSync(file), `${base} (sanctioned: ${why}) no longer exists — drop the entry`).toBe(true);
      if (base === "nodeStoreRegistry.ts") continue;
      const src = fs.readFileSync(file, "utf8");
      expect(/registerNodeForget/.test(src), `${base} now registers — drop the redundant sanction`).toBe(false);
    }
  });
});

describe("[[A1]] visualGraphCalculator — the socket box's greppable half", () => {
  // The rendering half (RF measures the Handle's box; a transform or an
  // unmeasured constant misreports the cable endpoint) is
  // scripts/socket-box-probe.mjs on the live page. The known REGRESSION VECTORS
  // are textual and each has bitten before: losing the deterministic
  // 12×12/line-height:0 box, reintroducing a fixed INPUT_ROW_TOP-style constant,
  // or positioning the dot with a transform. This pins that greppable half.
  it("socket.css keeps the deterministic box (display:block, size var at 12px, line-height 0)", () => {
    const css = fs.readFileSync(path.join(SRC, "components/socket.css"), "utf8");
    expect(/display: block/.test(css), "socket span must be display:block").toBe(true);
    expect(/width: var\(--socket-size, 12px\)/.test(css), "the 12px size variable fallback").toBe(true);
    expect(/height: var\(--socket-size, 12px\)/.test(css), "width === height via the same variable").toBe(true);
    expect(/line-height: 0/.test(css), "line-height: 0 (the measured offset box)").toBe(true);
  });

  it("no transform positioning in the socket component", () => {
    const src = codeLines(path.join(SRC, "components/NodeSocket.tsx")).join("\n");
    expect(/transform:\s*[`'"]?translate/.test(src), "NodeSocket positions the dot with a transform (offsetTop ignores it)").toBe(false);
  });
});

// [[node-classes#Frame input labels]]
describe("[[components#The design system]] — frame-input labels follow the column-role grammar", () => {
  // A frame input's label is the ONE place the expected columns can be read
  // before wiring (aligned columns arrive as one frame input by design). Roles
  // join with " + " in Title case; a no-expectation input is a plain noun; shape
  // parentheticals are banned (the socket glyph + Legend already say the shape).
  const ROLE = /^[A-Z][A-Za-z0-9]*$/;                       // "Value", "OHLC"
  const NOUN = /^[A-Z][A-Za-z0-9]*( [A-Z][A-Za-z0-9]*)*$/;  // "Frame", "Data"
  // nodes/tableLambda.ts: the λ-table inputs carry the λ ARGUMENT name and
  // optionality — an argument-binding hint, not a shape (the rule's exception).
  const LAMBDA_FORM = /^([A-Z][A-Za-z0-9]* \([a-z][a-z0-9]*\)|[a-z][a-z0-9]* \(optional\))$/;

  function labelOk(label: string): boolean {
    if (label.includes(" + ")) {
      const roles = label.split(" + ");
      // Every role a Title-case token; spaced-out single letters ("O H L C")
      // can't happen — a space inside a role fails ROLE.
      return roles.length >= 2 && roles.every((r) => ROLE.test(r));
    }
    if (/[()]/.test(label)) return false; // shape parentheticals
    if (!NOUN.test(label)) return false;
    // A multi-word noun of single letters is an initialism spaced out — banned.
    const words = label.split(" ");
    return !(words.length > 1 && words.every((w) => w.length === 1));
  }

  it("every frameIn/anyTableIn label parses (roles ' + '-joined, or a plain noun)", () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const isLambdaFile = /nodes[/\\]tableLambda\.ts$/.test(file);
      for (const [i, line] of codeLines(file).entries()) {
        for (const m of line.matchAll(/(?:frameIn|anyTableIn)\("([^"]*)"/g)) {
          const label = m[1];
          const ok = labelOk(label) || (isLambdaFile && LAMBDA_FORM.test(label));
          if (!ok) offenders.push(`${rel(file)}:${i + 1} "${label}"`);
        }
      }
    }
    expect(offenders, "labels violating the frameLabelGrammar grammar ([[components#The design system]])").toEqual([]);
  });
});

// ─── heroChipRow: [[components#The value box]] ───────────────────────────────
describe("heroChipRow: hero-box chips use the shared --chip row, never an inline alignment", () => {
  const COMPONENTS = path.join(SRC, "components");
  const CHIP_TAG = /<(ChartChip|DiagramChip|DocumentChip|ErrorChip)[\s/>]/;
  const INLINE_ALIGN = /style=\{\{[^}]*\b(justifyContent|alignItems|display)\b/;
  it("no component sets justifyContent / alignItems / display inline on a display-value box", () => {
    const offenders: string[] = [];
    for (const file of walk(COMPONENTS)) {
      fs.readFileSync(file, "utf8").split(/\r?\n/).forEach((line, i) => {
        if (line.includes("solenoid-node__display-value") && INLINE_ALIGN.test(line)) offenders.push(`${path.relative(SRC, file)}:${i + 1}`);
      });
    }
    expect(offenders, "use className solenoid-node__display-value--chip (heroChipRow)").toEqual([]);
  });
  it("every chart-kind card's chip row carries the --chip modifier", () => {
    const missing: string[] = [];
    for (const file of walk(COMPONENTS)) {
      fs.readFileSync(file, "utf8").split(/\r?\n/).forEach((line, i) => {
        if (!line.includes("solenoid-node__display-value") || !CHIP_TAG.test(line)) return;
        if (!line.includes("solenoid-node__display-value--chip")) missing.push(`${path.relative(SRC, file)}:${i + 1}`);
      });
    }
    expect(missing, "a chip row without the --chip modifier (heroChipRow)").toEqual([]);
  });
});

describe("[[A1]] visualGraphCalculator — the movement stack reads sizes through measuredBox", () => {
  // [[auto-arrange-tidy#Size reads]] lists the exceptions that stand.
  const STACK = ["tidyArrange.ts", "groupPush.ts", "groupPushCore.ts", "groupLogic.ts", "groupCollapse.ts",
    "standoffs.ts", "standoffSolver.ts", "flyToNode.ts", "fcDocking.ts", "canvasActions.ts", "OutlinePanel.tsx", "zoomAt.ts"];
  it("no unsanctioned offsetWidth/offsetHeight read outside nodeSize.ts", () => {
    const bad: string[] = [];
    for (const f of STACK) {
      const raw = fs.readFileSync(path.join(SRC, f), "utf8").split("\n");
      raw.forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, "");
        if (!/offset(Width|Height)\b/.test(code)) return;
        if (/void el\.offsetWidth/.test(code)) return; // the reflow kick, not a size read
        if (/measuredBox exception:/.test((raw[i - 1] ?? "") + (raw[i - 2] ?? ""))) return; // a two-line read shares one marker
        bad.push(`${f}:${i + 1}`);
      });
    }
    expect(bad, "read the size through measuredBox (nodeSize.ts), or sanction the line with `// measuredBox exception: <reason>`").toEqual([]);
  });
});

describe("[[B19]] spreadsheetHabits — no raw text field commits per keystroke", () => {
  // [[components#The rules]]; the draft-commit fields' onChange is their commit, so only raw elements are scanned.
  it("no <input> or <textarea> onChange calls processGraph", () => {
    const bad: string[] = [];
    for (const file of walk(SRC).filter((p) => p.endsWith(".tsx"))) {
      const lines = fs.readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (!/onChange=/.test(line) || !/processGraph/.test(line)) return;
        // The element this handler belongs to: the nearest opening tag above.
        let tag = "";
        for (let j = i; j >= Math.max(0, i - 12); j--) {
          const m = lines[j].match(/<([A-Za-z][\w.]*)\b/);
          if (m) { tag = m[1]; break; }
        }
        if (tag !== "input" && tag !== "textarea") return;
        const open = lines.slice(Math.max(0, i - 12), i + 1).join(" ");
        if (tag === "input" && /type=["'](checkbox|radio|range|color|file|date)/.test(open)) return;
        bad.push(`${rel(file)}:${i + 1}`);
      });
    }
    expect(bad, "route the edit through useDraftCommit; onChange must not recompute the graph").toEqual([]);
  });

  // The same, one or two local calls deep: `onChange={(e) => onFlags(e.target.value)}` where onFlags recomputes.
  it("no <input> or <textarea> onChange reaches processGraph through a local function", () => {
    expect(rawFieldsReaching(/processGraph\(/), "route the edit through useDraftCommit; onChange must not recompute the graph").toEqual([]);
  });

  // A keystroke that writes the node or saves leaks the half-typed draft to any recompute and to the save.
  it("no <input> or <textarea> onChange writes the node or schedules a save", () => {
    const WRITES = /\b(?:data|node!?)\.\w+(?:\.\w+)*\s*=[^=]|scheduleAutosave\(/;
    expect(rawFieldsReaching(WRITES), "keep the draft local and write it in useDraftCommit's commit").toEqual([]);
  });
});

function rawFieldsReaching(effect: RegExp): string[] {
  {
    const bad: string[] = [];
    for (const file of walk(SRC).filter((p) => p.endsWith(".tsx"))) {
      const src = fs.readFileSync(file, "utf8");
      const lines = src.split("\n");
      const bodies = new Map<string, string>();
      lines.forEach((line, i) => {
        const m = line.match(/^\s*(?:function\s+(\w+)\s*\(|const\s+(\w+)\s*=\s*(?:\([^)]*\)|\w+)\s*=>)/);
        const name = m?.[1] ?? m?.[2];
        if (!name) return;
        let depth = 0, end = i;
        for (let j = i; j < Math.min(lines.length, i + 40); j++) {
          for (const ch of lines[j]) depth += ch === "{" ? 1 : ch === "}" ? -1 : 0;
          end = j;
          if (depth <= 0 && (j > i || /[{}]/.test(lines[j]) || /;\s*$/.test(lines[j]))) break;
        }
        bodies.set(name, lines.slice(i, end + 1).join("\n"));
      });
      const recomputes = (text: string, depth: number): boolean => {
        if (effect.test(text)) return true;
        if (depth === 0) return false;
        for (const call of text.matchAll(/\b(\w+)\(/g)) {
          const body = bodies.get(call[1]);
          if (body && body !== text && recomputes(body, depth - 1)) return true;
        }
        return false;
      };
      lines.forEach((line, i) => {
        const h = line.match(/onChange=\{(.*)\}\s*$/);
        if (!h) return;
        let tag = "";
        for (let j = i; j >= Math.max(0, i - 12); j--) {
          const m = lines[j].match(/<([A-Za-z][\w.]*)\b/);
          if (m) { tag = m[1]; break; }
        }
        if (tag !== "input" && tag !== "textarea") return;
        const open = lines.slice(Math.max(0, i - 12), i + 1).join(" ");
        if (tag === "input" && /type=["'](checkbox|radio|range|color|file|date)/.test(open)) return;
        if (recomputes(h[1], 2)) bad.push(`${rel(file)}:${i + 1}`);
      });
    }
    return bad;
  }
}

// [[engineering#Heavy libraries load lazily]]
describe("[[B2]] webTryDesktopFull — recharts is imported statically by exactly one module", () => {
  it("only components/chartRender.tsx imports recharts", () => {
    const importers = walk(SRC)
      .filter((f) => /from\s+["']recharts["']/.test(fs.readFileSync(f, "utf8")))
      .map(rel);
    expect(importers).toEqual(["components/chartRender.tsx"]);
  });
  it("pele and elkjs are never imported statically", () => {
    const importers = walk(SRC)
      .filter((f) => /^import (?!type )[^;]*from\s+["'](pele|elkjs)/m.test(fs.readFileSync(f, "utf8")))
      .map(rel);
    expect(importers).toEqual([]);
  });
});

describe("[[add-menu#Naming a placed node]] — no component syncs a label on an op change", () => {
  it("no component writes an op's catalog label into node.label", () => {
    const offenders: string[] = [];
    for (const file of walk(path.join(SRC, "components"))) {
      codeLines(file).forEach((l, i) => {
        if (/setLabel\(\s*[A-Z_]+_OP_META\[/.test(l) || /\.label\s*=\s*[A-Z_]+_OP_META\[/.test(l)) {
          offenders.push(`${path.relative(SRC, file)}:${i + 1}`);
        }
      });
    }
    expect(offenders, "an op switch must leave node.label alone; nodeDisplayName derives the title from the op").toEqual([]);
  });
});

describe("the shared test project never runs a module mock", () => {
  // Shared-project files share one module cache per worker: a vi.mock there misses a
  // module another file already loaded, and reaches every file after it.
  it("every test file that calls vi.mock or vi.doMock is on vitest.config.ts's ISOLATED list", () => {
    const root = path.resolve(SRC, "../..");
    const cfg = fs.readFileSync(path.join(root, "vitest.config.ts"), "utf8");
    const isolated = new Set([...(cfg.match(/const ISOLATED = \[([\s\S]*?)\];/)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]));
    expect(isolated.size).toBeGreaterThan(0);
    const tests: string[] = [];
    const scan = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === "node_modules") continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) scan(p);
        else if (/\.test\.tsx?$/.test(e.name)) tests.push(path.relative(root, p).split(path.sep).join("/"));
      }
    };
    for (const d of ["tests", "scripts", "packages"]) scan(path.join(root, d));
    const leaks = tests.filter((f) => /\bvi\.(doMock|mock)\(/.test(fs.readFileSync(path.join(root, f), "utf8")) && !isolated.has(f));
    expect(leaks, `add to ISOLATED in vitest.config.ts: ${leaks.join(", ")}`).toEqual([]);
  });
});

// ─── heroLast: [[components#The value box]] ──────────────────────────────────
describe("heroLast: nothing that acts on the answer sits under a card's result box", () => {
  const RESULT = /<(ValueDisplay|ResultDisplay|TableDisplay|FrameDisplay|FrameOrCubeDisplay)\b/;
  const AFTER = /<(RecalcButton|FormulaError)\b|solenoid-expr__error|violations\.length/;
  it("no RecalcButton, error line or status note follows a result display inside a NodeShell", () => {
    const offenders: string[] = [];
    for (const file of walk(path.join(SRC, "components"))) {
      let seen = false;
      fs.readFileSync(file, "utf8").split(/\r?\n/).forEach((line, i) => {
        if (/<NodeShell\b/.test(line) || /<\/NodeShell>/.test(line)) seen = false;
        if (seen && AFTER.test(line)) offenders.push(`${path.relative(SRC, file)}:${i + 1}`);
        if (RESULT.test(line)) seen = true;
      });
    }
    expect(offenders, "move it above the result box (heroLast)").toEqual([]);
  });
});

describe("[[B19]] spreadsheetHabits — Enter is read through isEnter, so an input method's confirming Enter never commits", () => {
  const plugin = path.resolve(SRC, "../../obsidian-plugin/src");
  const files = [...walk(SRC), ...walk(plugin), path.resolve(SRC, "../devCopyEdit.ts")].filter((f) => !f.endsWith("enterKey.ts"));
  it("no source file compares a key to \"Enter\" directly", () => {
    const offenders: string[] = [];
    for (const file of files) {
      codeLines(file).forEach((line, i) => {
        if (/\.key\s*[!=]==?\s*["']Enter["']/.test(line)) offenders.push(`${path.relative(SRC, file).replace(/\\/g, "/")}:${i + 1}`);
      });
    }
    expect(offenders, "use isEnter(e) from src/graph/enterKey.ts").toEqual([]);
  });
});

describe("[[pointer-gestures#Opt-out classes]] — a pad dragged inside a card carries .nodrag", () => {
  // React Flow's drag listens natively on the card's wrapper, below React's root listener, so a React
  // stopPropagation() runs too late and the press drags the card too. `.nodrag` is the one opt-out it reads.
  const SANCTIONED: Record<string, string> = {
    "components/DrawnCableCapture.tsx": "the canvas's own drawing layer, not inside a card",
    "components/DrawnCableLayer.tsx": "the canvas's own drawing layer, not inside a card",
    "components/IsolateEndpoints.tsx": "canvas chrome around an isolated card, not inside one",
    "components/PopupResizeGrip.tsx": "a popup outside the canvas",
  };

  it("every component that captures the pointer marks its surface .nodrag (or is sanctioned, with a reason)", () => {
    const offenders = walk(path.join(SRC, "components"))
      .filter((f) => !SANCTIONED[rel(f)])
      .filter((f) => {
        const src = codeLines(f).join("\n");
        return src.includes("setPointerCapture") && !/\bnodrag\b/.test(src);
      })
      .map(rel);
    expect(offenders, "add className=\"nodrag nopan\" to the element that takes the drag").toEqual([]);
  });

  it("the sanctioned list stays honest", () => {
    for (const f of Object.keys(SANCTIONED)) {
      const p = path.join(SRC, f);
      expect(fs.existsSync(p), f).toBe(true);
      expect(fs.readFileSync(p, "utf8").includes("setPointerCapture"), f).toBe(true);
    }
  });
});
