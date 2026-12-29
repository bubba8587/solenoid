// [[C10]] socketLattice, [[save-format#A save loses nothing quietly]], [[group-expand-push#Who is a member]],
// [[components#Card chrome]]
import { readFileSync } from "node:fs";
import { describe, it, expect, beforeAll } from "vitest";
import { GraphNode, GraphSocket } from "../../src/graph/graphModel";
import * as Nodes from "../../src/graph/nodeClasses";
import { SolenoidSocket, canConnect } from "../../src/graph/sockets";
import { CURRENT_SAVE_VERSION } from "../../src/graph/persistenceCore";
import { parseNoteFrontmatter } from "../../src/graph/noteFrontmatter";
import { extractInit } from "../../src/graph/nodeInit";

// Validates every seed graph against the REAL node classes: each saved type
// resolves to a constructor, each connection lands on sockets that exist with
// compatible types, and cross-references (group members, FC hosts, standoff
// ends) resolve. Hand-authored seeds (and refactors that rename a class or a
// socket key) fail here instead of silently dropping nodes at load time.

type SavedNode = {
  id: string; type: string;
  init?: Record<string, unknown>;
  literals?: Record<string, number>;
  stringLiterals?: Record<string, string>;
  collapsed?: boolean;
};
type SavedConnection = { source: string; sourceOutput: string; target: string; targetInput: string };
type SavedStandoff = { a: { nodeId: string; anchor: string }; b: { nodeId: string; anchor: string }; min: number; max: number };
type SavedGraph = { v: number; nodes: SavedNode[]; connections: SavedConnection[]; standoffs?: SavedStandoff[] };

const ANCHORS = new Set(["n", "e", "s", "w", "ne", "nw", "se", "sw"]);
/** Node types whose `body` is markdown prose the user reads on the canvas. */
const PROSE_TYPES = new Set(["NoteNode", "ReportNode", "ImportObsidianNode", "PresentationNode"]);

const seedModules = import.meta.glob(["../../src/graph/seedGraphs/*.json", "../../src/graph/seedGraphs/packs/*.json"], { eager: true }) as Record<
  string, { default?: SavedGraph } & SavedGraph
>;

type Port = { socket?: GraphSocket };
type AnyNode = GraphNode & {
  inputs: Record<string, Port | undefined>;
  outputs: Record<string, Port | undefined>;
};

function dataTypeOf(port: Port | undefined): string | null {
  const s = port?.socket;
  return s instanceof SolenoidSocket ? s.dataType : null;
}

const componentSources = import.meta.glob("../../src/graph/components/*.tsx", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;
const iconFaceCss = readFileSync("src/graph/components/IconFace.css", "utf8");

/** The classes whose collapsed card is an icon box, read off the components. One missed here gets the wider, stricter range. */
const ICON_BOX_TYPES = new Set(Object.values(componentSources).flatMap((src) =>
  src.split(/^(?=export )/m).flatMap((chunk) => {
    const name = /^export (?:function|const) (\w+)Component\b/.exec(chunk)?.[1];
    return name && /iconCollapse=\{\{|= make\w*NodeComponent\b[\s\S]*\bicon:/.test(chunk) ? [`${name}Node`] : [];
  })));

type OpenSize = { width?: number; height?: number };
type Range = { min: number; max: number };

/** Where a card's center can be. An open card has one size. A collapsed one is as wide as its text, which only a browser
 *  measures, so it gets every size it can be drawn at: an icon box (IconFace.css, borders in), else anything from the
 *  smallest collapse up to the widest (CollapsedCell.css) or the open card. */
function centerRange(sn: SavedNode, open: OpenSize | undefined): { x: Range; y: Range } {
  const { x, y } = sn as unknown as { x: number; y: number };
  const w = (sn.init?.width as number) ?? open?.width ?? 180;
  const h = (sn.init?.height as number) ?? open?.height ?? 100;
  const [wide, tall] = !sn.collapsed ? [[w, w], [h, h]]
    : ICON_BOX_TYPES.has(sn.type) ? [[56, 164], [40, 61]]
    : [[56, Math.max(w, 224)], [40, Math.max(h, 61)]];
  return { x: { min: x + wide[0] / 2, max: x + wide[1] / 2 }, y: { min: y + tall[0] / 2, max: y + tall[1] / 2 } };
}

/** A member whose center can fall outside its group, and a bystander whose center can fall inside an open one. */
function groupProblems(nodes: SavedNode[], openSize: (id: string) => OpenSize | undefined): string[] {
  const centers = new Map<string, { x: Range; y: Range }>();
  const groups: { id: string; x: Range; y: Range; members: string[]; collapsed: boolean }[] = [];
  for (const sn of nodes) {
    const members = sn.init?.members as string[] | undefined;
    if (!Array.isArray(members)) { centers.set(sn.id, centerRange(sn, openSize(sn.id))); continue; }
    const { x, y } = sn as unknown as { x: number; y: number };
    const open = openSize(sn.id);
    const w = (sn.init?.width as number) ?? open?.width ?? 180;
    const h = (sn.init?.height as number) ?? open?.height ?? 100;
    groups.push({ id: sn.id, x: { min: x, max: x + w }, y: { min: y, max: y + h }, members, collapsed: sn.init?.collapsed === true });
  }
  const within = (a: Range, b: Range) => a.min >= b.min && a.max <= b.max;
  const meets = (a: Range, b: Range) => a.max >= b.min && a.min <= b.max;
  const span = (r: Range) => (r.min === r.max ? `${Math.round(r.min)}` : `${Math.round(r.min)}..${Math.round(r.max)}`);
  const at = (c: { x: Range; y: Range }) => `(${span(c.x)},${span(c.y)})`;

  const problems: string[] = [];
  const owner = new Map<string, string>();
  for (const grp of groups) {
    for (const m of grp.members) {
      if (owner.has(m)) problems.push(`${m} is in two groups (${owner.get(m)} and ${grp.id})`);
      owner.set(m, grp.id);
      const c = centers.get(m);
      if (!c) continue; // dangling — caught by the resolve test
      if (!within(c.x, grp.x) || !within(c.y, grp.y)) problems.push(`member ${m} center ${at(c)} outside group ${grp.id} box`);
    }
  }
  // Bystanders: a non-member center inside an EXPANDED group's box gets
  // absorbed by the next reconcile. (Collapsed groups render small, and
  // expand-push clears neighbors, so only expanded boxes are landmines.)
  for (const grp of groups.filter((x) => !x.collapsed)) {
    for (const [id, c] of centers) {
      if (grp.members.includes(id)) continue;
      if (meets(c.x, grp.x) && meets(c.y, grp.y)) problems.push(`non-member ${id} center ${at(c)} inside group ${grp.id} box — will be absorbed on reconcile`);
    }
  }
  return problems;
}

describe("the group box check", () => {
  const group = { id: "g", type: "GroupNode", x: 0, y: 0, init: { width: 400, height: 300, members: ["m"] } };
  const check = (id: string, x: number, y: number, collapsed: boolean, type = "FilterFrameNode") =>
    groupProblems([group, { id, type, x, y, collapsed } as SavedNode], () => ({ width: 180, height: 240 }));

  it("measures a collapsed card at its drawn size and an open one at its full size", () => {
    expect(check("m", 100, 220, true)).toEqual([]);
    expect(check("m", 100, 220, false)).toHaveLength(1);
  });

  it("still catches a collapsed member outside its group, past any edge", () => {
    for (const [x, y] of [[-40, 100], [330, 100], [100, -30], [100, 275]]) expect(check("m", x, y, true), `${x},${y}`).toHaveLength(1);
  });

  it("still catches a collapsed bystander inside a group, and leaves one outside alone", () => {
    for (const [x, y] of [[100, 100], [-40, 100], [370, 100], [100, 275]]) expect(check("other", x, y, true), `${x},${y}`).toHaveLength(1);
    expect(check("other", 420, 100, true)).toEqual([]);
  });

  it("holds a collapsed card that is no icon box to every size up to its open one", () => {
    expect(check("m", 100, 220, true, "ChartNode")).toHaveLength(1);
    expect(check("m", 100, 100, true, "ChartNode")).toEqual([]);
  });

  it("knows the icon boxes and the size they are drawn at", () => {
    for (const t of ["FilterFrameNode", "GetColumnNode", "AggregateNode", "ArithmeticNode", "NotNode"]) expect(ICON_BOX_TYPES.has(t), t).toBe(true);
    for (const t of ["ChartNode", "DisplayNode"]) expect(ICON_BOX_TYPES.has(t), t).toBe(false);
    for (const rule of ["min-width: 56px", "max-width: 160px", "padding: 4px 14px", "height: 32px", "line-height: 14px", "margin-bottom: 3px"]) expect(iconFaceCss).toContain(rule);
  });
});

// The menu fields are mandatory: a seed without them falls into an unlabeled
// alphabetical tail (the pre-grouping menu), and duplicate orders make the
// listing depend on filename tiebreaks. The version pin keeps every seed on the
// single live save format — the loader refuses any other (persistenceCore).
describe("seed menu fields", () => {
  type MenuFields = { v?: unknown; label?: unknown; order?: unknown; group?: unknown };
  const entries = Object.entries(seedModules).map(([path, mod]) => ({
    name: path.replace(/^.*seedGraphs\//, ""),
    m: (mod.default ?? mod) as MenuFields,
  }));

  it("every seed is the current save format", () => {
    const stale = entries.filter(({ m }) => m.v !== CURRENT_SAVE_VERSION).map(({ name }) => name);
    expect(stale, `not v${CURRENT_SAVE_VERSION}: ${stale.join(", ")}`).toEqual([]);
  });

  it("every seed declares label, group, and a unique order", () => {
    const problems: string[] = [];
    const byOrder = new Map<number, string>();
    for (const { name, m } of entries) {
      if (typeof m.label !== "string" || !m.label) problems.push(`${name}: missing "label"`);
      if (typeof m.group !== "string" || !m.group) problems.push(`${name}: missing "group"`);
      if (typeof m.order !== "number") {
        problems.push(`${name}: missing "order"`);
      } else if (byOrder.has(m.order)) {
        problems.push(`${name}: order ${m.order} collides with ${byOrder.get(m.order)}`);
      } else {
        byOrder.set(m.order, name);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

for (const [path, mod] of Object.entries(seedModules)) {
  const g = (mod.default ?? mod) as SavedGraph;
  const name = path.replace("./seedGraphs/", "");

  describe(`seed ${name}`, () => {
    const byId = new Map<string, AnyNode>();
    const unknownTypes: string[] = [];
    // Built before any test so every test reads it whatever order the runner picks.
    beforeAll(() => {
      for (const sn of g.nodes) {
        const Ctor = (Nodes as unknown as Record<string, unknown>)[sn.type] as
          (new (init?: Record<string, unknown>) => AnyNode) | undefined;
        if (typeof Ctor !== "function") { unknownTypes.push(`"${sn.type}" (id ${sn.id})`); continue; }
        const node = new Ctor({ ...sn.init });
        const anyNode = node as unknown as Record<string, unknown>;
        if (sn.literals) anyNode.literals = { ...sn.literals };
        if (sn.stringLiterals) anyNode.stringLiterals = { ...sn.stringLiterals };
        byId.set(sn.id, node);
      }
    });

    it("every node type constructs", () => {
      expect(unknownTypes, `unknown node types: ${unknownTypes.join(", ")}`).toEqual([]);
    });

    // [[inline-literal-maps#Seeds are checked when they are written]]
    it("authored literals land on inline-editable (declaring) classes only", () => {
      const problems: string[] = [];
      for (const sn of g.nodes) {
        const Ctor = (Nodes as unknown as Record<string, unknown>)[sn.type] as
          (new (init?: Record<string, unknown>) => AnyNode) | undefined;
        if (!Ctor) continue; // unknown type — already failed above
        const fresh = new Ctor({ ...sn.init }) as unknown as Record<string, unknown>;
        for (const field of ["literals", "stringLiterals"] as const) {
          const authored = sn[field];
          if (!authored || Object.keys(authored).length === 0) continue;
          if (typeof fresh[field] !== "object") {
            problems.push(
              `${sn.id} (${sn.type}) authors ${field} {${Object.keys(authored).join(", ")}} ` +
              `but the class doesn't declare ${field} — its card is wire-driven, so this ` +
              `hardcodes a value the user can't edit inline. Wire a visible input node instead.`,
            );
          }
        }
      }
      expect(problems, problems.join("\n")).toEqual([]);
    });

    it("init holds only what extractInit captures, at every level", () => {
      const stale: string[] = [];
      const scan = (nodes: SavedNode[], where: string) => {
        for (const sn of nodes) {
          const Ctor = (Nodes as unknown as Record<string, unknown>)[sn.type] as
            (new (init?: Record<string, unknown>) => AnyNode) | undefined;
          if (!Ctor || !sn.init) continue;
          const captured = extractInit(new Ctor({ ...sn.init }));
          for (const k of Object.keys(sn.init)) if (!(k in captured)) stale.push(`${where}${sn.id} (${sn.type}) init.${k}`);
          const inner = (sn.init.internal as { nodes?: SavedNode[] } | undefined)?.nodes;
          if (inner) scan(inner, `${where}${sn.id} > `);
        }
      };
      scan(g.nodes, "");
      expect(stale, stale.join("\n")).toEqual([]);
    });

    it("every connection lands on existing, compatible sockets", () => {
      for (const c of g.connections) {
        const src = byId.get(c.source);
        const tgt = byId.get(c.target);
        expect(src, `connection source ${c.source} missing`).toBeDefined();
        expect(tgt, `connection target ${c.target} missing`).toBeDefined();
        const out = src!.outputs[c.sourceOutput];
        const inp = tgt!.inputs[c.targetInput];
        expect(out, `${c.source} has no output "${c.sourceOutput}"`).toBeDefined();
        expect(inp, `${c.target} has no input "${c.targetInput}"`).toBeDefined();
        const a = dataTypeOf(out);
        const b = dataTypeOf(inp);
        if (a && b) {
          // Use the DIRECTIONAL canConnect (out → in), the SAME check the app's
          // connection guard runs — not the laxer symmetric areCompatible. A seed
          // connection that areCompatible allows but canConnect refuses is silently
          // DROPPED on load (this exact gap shipped the PF "projected nest egg = -$2k"
          // bug: Expression `numlist` outputs into `number` inputs, blocked by
          // canConnect). Catch it here instead.
          expect(
            canConnect(a as never, b as never),
            `${c.source}.${c.sourceOutput} (${a}) → ${c.target}.${c.targetInput} (${b}) would DROP on load (canConnect false)`,
          ).toBe(true);
        }
      }
    });

    // Group geometry invariants — violations here are the "groups freak out"
    // bug: reconcileGroupBox / drag-reconcile absorb any node whose CENTER
    // falls inside a group's box, so a seed group overlapping bystanders (or a
    // member whose center sits outside its own box) silently rewires
    // membership the first time the user drags or autofits.
    it("group boxes contain exactly their members' centers", () => {
      const problems = groupProblems(g.nodes, (id) => byId.get(id) as unknown as OpenSize | undefined);
      expect(problems, problems.join("\n")).toEqual([]);
    });

    it("group members, FC hosts, and standoff ends resolve", () => {
      for (const sn of g.nodes) {
        const members = sn.init?.members as string[] | undefined;
        if (Array.isArray(members)) {
          for (const m of members) {
            expect(byId.has(m), `group ${sn.id} member ${m} missing`).toBe(true);
          }
        }
        const host = sn.init?.hostNodeId as string | undefined;
        if (typeof host === "string") {
          expect(byId.has(host), `FC ${sn.id} host ${host} missing`).toBe(true);
        }
      }
      for (const s of g.standoffs ?? []) {
        expect(byId.has(s.a.nodeId), `standoff end ${s.a.nodeId} missing`).toBe(true);
        expect(byId.has(s.b.nodeId), `standoff end ${s.b.nodeId} missing`).toBe(true);
        expect(ANCHORS.has(s.a.anchor) && ANCHORS.has(s.b.anchor)).toBe(true);
        expect(s.min).toBeLessThanOrEqual(s.max);
      }
    });

    // Note and Report bodies render with `breaks: true`, so a newline INSIDE a
    // paragraph is a hard <br> — the prose is frozen at whatever column the
    // author's editor wrapped at and cannot reflow to the card, which is what
    // the card's `pretty` wrapping (DESIGN.md §3) is there to do. A blank line
    // between paragraphs and one line per list item / table row are structure
    // and stay. 13 such breaks shipped across three seeds before this ran.
    it("prose bodies have no hard-wrapped lines mid-paragraph", () => {
      // A Knap tag line (`{% for %}`, `{% endif %}`) is template logic, not prose: it
      // renders to nothing, and the newline after it is eaten.
      const startsBlock = (line: string) =>
        /^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s?|\||```|~~~|!\[\[|\{%)/.test(line) || line.startsWith("    ");
      const tagOnly = (line: string) => /^\s*(\{%.*?%\}\s*)+$/.test(line);
      const problems: string[] = [];
      for (const sn of g.nodes) {
        if (!PROSE_TYPES.has(sn.type)) continue;
        const raw = sn.init?.body;
        if (typeof raw !== "string" || !raw.includes("\n")) continue;
        // A Note may open with a frontmatter block; only the RENDERED body below
        // it is prose (the block's lines are data, one field per line).
        const body = sn.type === "NoteNode" ? parseNoteFrontmatter(raw).body : raw;
        const lines = body.split("\n");
        let fenced = false;
        for (let i = 0; i < lines.length - 1; i++) {
          const cur = lines[i], next = lines[i + 1];
          if (/^\s*(```|~~~)/.test(cur)) fenced = !fenced;
          if (fenced) continue;
          // A blank line ends the paragraph; a heading closes its own block; a
          // block marker on the NEXT line means that line is not a continuation.
          if (!cur.trim() || !next.trim()) continue;
          if (/^\s*#{1,6}\s/.test(cur) || tagOnly(cur) || startsBlock(next)) continue;
          problems.push(
            `${sn.id} line ${i + 1} wraps mid-paragraph (renders as <br>):\n` +
              `      ...${cur.slice(-56)}\n    + ${next.slice(0, 56)}...`,
          );
        }
      }
      expect(problems, problems.join("\n")).toEqual([]);
    });
  });
}

describe("a seed name from a link", () => {
  it("names no seed when it is an object's built-in property", async () => {
    const { SEEDS } = await import("../../src/graph/seeds");
    for (const id of ["constructor", "__proto__", "toString", "hasOwnProperty"]) expect(SEEDS[id], id).toBeUndefined();
  });
});
