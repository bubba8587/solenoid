// [[save-format#A save loses nothing quietly]], [[save-format#The text form]], [[save-format#The sidecar]]
import { describe, it, expect } from "vitest";
import { writeTextForm, readTextForm } from "../../src/graph/textForm";
import type { SavedGraph } from "../../src/graph/persistence";



const seedModules = import.meta.glob("../../src/graph/seedGraphs/*.json", { eager: true }) as Record<
  string,
  { default?: SavedGraph } & SavedGraph
>;

for (const [path, mod] of Object.entries(seedModules)) {
  const g = (mod.default ?? mod) as SavedGraph;
  const name = path.replace("./seedGraphs/", "");

  describe(`text form round-trip: ${name}`, () => {
    let cached: { text1: string; reloaded: SavedGraph } | null = null;
    const round = () => {
      if (!cached) {
        const text1 = writeTextForm(g);
        cached = { text1, reloaded: readTextForm(text1) };
      }
      return cached;
    };

    it("second write is byte-identical to the first", () => {
      const { text1, reloaded } = round();
      const text2 = writeTextForm(reloaded);
      expect(text2).toBe(text1);
    });

    it("every node survives with a unique name and its original type", () => {
      const { reloaded } = round();
      expect(reloaded.nodes.length).toBe(g.nodes.length);
      const names = new Set(reloaded.nodes.map((n) => n.name));
      expect(names.size).toBe(reloaded.nodes.length);
      const originalTypes = new Set(g.nodes.map((n) => n.type));
      const reloadedTypes = new Set(reloaded.nodes.map((n) => n.type));
      expect(reloadedTypes).toEqual(originalTypes);
    });

    it("every connection survives, re-addressed by name", () => {
      const { reloaded } = round();
      expect(reloaded.connections.length).toBe(g.connections.length);
      // Every connection must resolve to real (name-addressed) nodes in the
      // round-tripped graph, and no two connections collapse into one.
      const names = new Set(reloaded.nodes.map((n) => n.name));
      const keys = new Set<string>();
      for (const c of reloaded.connections) {
        expect(names.has(c.source)).toBe(true);
        expect(names.has(c.target)).toBe(true);
        keys.add(`${c.source}.${c.sourceOutput}->${c.target}.${c.targetInput}`);
      }
      expect(keys.size).toBe(reloaded.connections.length);
    });

    it("node lines are in valid topological order (forward references only inside a real dependency cycle, if any)", () => {
      // A seed may hold a real cycle, whose own edges can't all point forward.
      const { text1: text } = round();
      const lines = text.split("\n---\n")[0].split("\n").filter((l) => l.length > 0);
      const adj = new Map<string, string[]>();
      for (const line of lines) {
        const name = line.slice(0, line.indexOf(":"));
        const refs = [...line.matchAll(/<-([A-Za-z_][A-Za-z0-9_]*)\./g)].map((m) => m[1]);
        for (const ref of refs) {
          const arr = adj.get(ref);
          if (arr) arr.push(name); else adj.set(ref, [name]);
        }
      }
      const inCycle = new Set<string>();
      for (const start of adj.keys()) {
        const stack = [start];
        const visited = new Set<string>();
        while (stack.length > 0) {
          const u = stack.pop()!;
          if (u === start && visited.size > 0) { inCycle.add(start); break; }
          if (visited.has(u)) continue;
          visited.add(u);
          for (const v of adj.get(u) ?? []) stack.push(v);
        }
      }
      const seen = new Set<string>();
      for (const line of lines) {
        const name = line.slice(0, line.indexOf(":"));
        const refs = [...line.matchAll(/<-([A-Za-z_][A-Za-z0-9_]*)\./g)].map((m) => m[1]);
        for (const ref of refs) {
          if (inCycle.has(ref) && inCycle.has(name)) continue; // a real cycle — no total order exists
          expect(seen.has(ref), `"${name}" references "${ref}" before it's defined`).toBe(true);
        }
        seen.add(name);
      }
    });

    it("standoffs and pins round-trip", () => {
      const { reloaded } = round();
      expect(reloaded.standoffs?.length ?? 0).toBe(g.standoffs?.length ?? 0);
      expect(reloaded.pins?.length ?? 0).toBe(g.pins?.length ?? 0);
    });
  });
}

describe("text form: unit cases", () => {
  const base: SavedGraph = { v: 2, nodes: [], connections: [] };


  it("round-trips every drawn-cable field, per-point angles included", () => {
    const g: SavedGraph = {
      v: 2,
      nodes: [],
      connections: [],
      drawnCables: [
        {
          points: [
            { x: -40, y: 12 },
            { x: 130, y: -8, angle: 135 },
            { x: 260, y: 90 },
          ],
          shape: "straight",
          arrows: "both",
          width: 3.6,
          headScale: 1.5,
          color: "vermilion",
        },
        {
          points: [{ x: 0, y: 0 }, { x: 20, y: 20 }],
          shape: "diagonal",
          arrows: "none",
          width: 1.2,
          headScale: 0.7,
          color: "teal",
        },
      ],
    };
    const reloaded = readTextForm(writeTextForm(g));
    expect(reloaded.drawnCables).toEqual(g.drawnCables);
    // And it is a FIXED POINT: a second pass changes nothing.
    expect(writeTextForm(reloaded)).toBe(writeTextForm(g));
  });

  it("omits the drawn-cable sidecar entirely when there are none", () => {
    const text = writeTextForm({ v: 2, nodes: [], connections: [] });
    expect(text.includes("drawnCables")).toBe(false);
    expect(readTextForm(text).drawnCables).toBeUndefined();
  });

  it("positions keep a node named like an Object.prototype member ([[save-format#A save loses nothing quietly]])", () => {
    const g: SavedGraph = {
      v: 2,
      nodes: [
        { id: "__proto__", name: "__proto__", type: "ValueInputNode", x: 40, y: 50, init: {} },
        { id: "constructor", name: "constructor", type: "ValueInputNode", x: 0, y: 0, init: {} },
      ],
      connections: [],
    };
    const text = writeTextForm(g);
    const back = readTextForm(text);
    expect(back.nodes.map((n) => [n.name, n.x, n.y])).toEqual([["__proto__", 40, 50], ["constructor", 0, 0]]);
    const noSidecar = readTextForm(text.split("\n---\n")[0] + "\n---\n{}");
    expect(noSidecar.nodes.map((n) => [n.x, n.y])).toEqual([[0, 0], [0, 0]]);
  });

  it("round-trips an empty graph", () => {
    const text1 = writeTextForm(base);
    const text2 = writeTextForm(readTextForm(text1));
    expect(text2).toBe(text1);
    expect(text1.startsWith("---\n")).toBe(true);
  });

  it("assigns type-scoped default names when a node has none", () => {
    const g: SavedGraph = {
      v: 2,
      nodes: [
        { id: "a1", type: "FilterNode", x: 0, y: 0, init: {} },
        { id: "a2", type: "FilterNode", x: 10, y: 10, init: {} },
      ],
      connections: [],
    };
    const reloaded = readTextForm(writeTextForm(g));
    const names = reloaded.nodes.map((n) => n.name).sort();
    expect(names).toEqual(["Filter_1", "Filter_2"]);
  });

  it("round-trips per-column frame formats through the sidecar (name-addressed)", () => {
    const g: SavedGraph = {
      v: 2,
      nodes: [{ id: "a1", type: "FrameInputNode", name: "Data", x: 0, y: 0, init: {} }],
      connections: [],
      frameFormats: [
        { nodeId: "a1", column: "Revenue", ann: { format: "decimal", unit: "none", decimalDigits: 2, decimalMode: "places" } },
        { nodeId: "a1", column: "Share", ann: { format: "percent", unit: "none" } },
      ],
    };
    const reloaded = readTextForm(writeTextForm(g));
    expect(reloaded.frameFormats).toHaveLength(2);
    // nodeId is name-addressed in the text form (name === id here).
    expect(reloaded.frameFormats![0]).toMatchObject({ nodeId: "Data", column: "Revenue", ann: { format: "decimal", decimalDigits: 2 } });
    expect(reloaded.frameFormats![1]).toMatchObject({ column: "Share", ann: { format: "percent" } });
  });

  it("round-trips the file-write stamp (savedAt) through the sidecar", () => {
    const g: SavedGraph = {
      v: 2,
      nodes: [{ id: "a1", type: "FilterNode", name: "F", x: 0, y: 0, init: {} }],
      connections: [],
      savedAt: 1786871100000,
    };
    expect(readTextForm(writeTextForm(g)).savedAt).toBe(1786871100000);
    // And an unstamped graph stays unstamped — the writer must not invent one.
    expect(readTextForm(writeTextForm({ v: 2, nodes: [], connections: [] })).savedAt).toBeUndefined();
  });

  it("re-synthesizes a name that collides with another node's name", () => {
    const g: SavedGraph = {
      v: 2,
      nodes: [
        { id: "a1", type: "FilterNode", name: "Dup", x: 0, y: 0, init: {} },
        { id: "a2", type: "SortNode", name: "Dup", x: 10, y: 10, init: {} },
      ],
      connections: [],
    };
    const reloaded = readTextForm(writeTextForm(g));
    const names = reloaded.nodes.map((n) => n.name);
    expect(new Set(names).size).toBe(2);
  });

  it("round-trips a connection whose source-output key contains spaces (frontmatter socket)", () => {
    // A Note's `unit price: 5` makes an output keyed "unit price".
    const g: SavedGraph = {
      v: 2,
      nodes: [
        { id: "n1", type: "NoteNode", name: "Note_1", x: 0, y: 0, init: { title: "T", body: "---\nunit price: 5\n---\n" } },
        { id: "n2", type: "DisplayNode", name: "Display_1", x: 100, y: 0, init: {} },
      ],
      connections: [{ source: "n1", sourceOutput: "unit price", target: "n2", targetInput: "in" }],
    };
    const text1 = writeTextForm(g);
    const reloaded = readTextForm(text1);
    expect(reloaded.connections).toEqual([
      { source: "Note_1", sourceOutput: "unit price", target: "Display_1", targetInput: "in" },
    ]);
    expect(writeTextForm(reloaded)).toBe(text1); // byte-identical second write
  });

  it("keeps a dotted output key bare (first-dot split; names never contain dots)", () => {
    const g: SavedGraph = {
      v: 2,
      nodes: [
        { id: "n1", type: "NoteNode", name: "Note_1", x: 0, y: 0, init: {} },
        { id: "n2", type: "DisplayNode", name: "Display_1", x: 100, y: 0, init: {} },
      ],
      connections: [{ source: "n1", sourceOutput: "price.usd", target: "n2", targetInput: "in" }],
    };
    const text = writeTextForm(g);
    expect(text).toContain("in<-Note_1.price.usd"); // unquoted — grammar unchanged for the common shapes
    expect(readTextForm(text).connections[0].sourceOutput).toBe("price.usd");
  });

  it("round-trips an output key containing quotes and backslashes", () => {
    const hostile = 'we"ird\\key';
    const g: SavedGraph = {
      v: 2,
      nodes: [
        { id: "n1", type: "NoteNode", name: "Note_1", x: 0, y: 0, init: {} },
        { id: "n2", type: "DisplayNode", name: "Display_1", x: 100, y: 0, init: {} },
      ],
      connections: [{ source: "n1", sourceOutput: hostile, target: "n2", targetInput: "in" }],
    };
    const reloaded = readTextForm(writeTextForm(g));
    expect(reloaded.connections[0].sourceOutput).toBe(hostile);
  });

  it("encodes a value with embedded newlines and quotes on one line", () => {
    const g: SavedGraph = {
      v: 2,
      nodes: [
        {
          id: "n1",
          type: "NoteNode",
          x: 0,
          y: 0,
          init: { body: 'line one\nline "two"\nline three', title: "T" },
        },
      ],
      connections: [],
    };
    const text = writeTextForm(g);
    const nodeLine = text.split("\n---\n")[0];
    expect(nodeLine.split("\n").length).toBe(1);
    const reloaded = readTextForm(text);
    expect(reloaded.nodes[0].init.body).toBe('line one\nline "two"\nline three');
  });

  it("translates hostNodeId / members id-references to names", () => {
    const g: SavedGraph = {
      v: 2,
      nodes: [
        { id: "host", type: "SortNode", name: "Sort_1", x: 0, y: 0, init: {} },
        { id: "fc", type: "FormatControllerNode", name: "FC_1", x: 10, y: 0, init: { hostNodeId: "host" } },
        { id: "m1", type: "SortNode", name: "Member_1", x: 0, y: 20, init: {} },
        { id: "grp", type: "GroupNode", name: "Group_1", x: 0, y: 40, init: { members: ["host", "m1"] } },
      ],
      connections: [],
    };
    const text = writeTextForm(g);
    expect(text).toContain('hostNodeId="Sort_1"');
    expect(text).toContain('members=["Sort_1","Member_1"]');
    const reloaded = readTextForm(text);
    const fc = reloaded.nodes.find((n) => n.name === "FC_1")!;
    expect(fc.init.hostNodeId).toBe("Sort_1");
    const grp = reloaded.nodes.find((n) => n.name === "Group_1")!;
    expect(grp.init.members).toEqual(["Sort_1", "Member_1"]);
  });

  it("translates Presentation step node-id sets to names", () => {
    const g: SavedGraph = {
      v: 2,
      nodes: [
        { id: "a", type: "NumberNode", name: "Number_1", x: 0, y: 0, init: {} },
        { id: "b", type: "NumberNode", name: "Number_2", x: 0, y: 20, init: {} },
        {
          id: "p", type: "PresentationNode", name: "Presentation_1", x: 10, y: 0,
          init: { label: "Deck", steps: [{ title: "Intro", nodeIds: ["a"] }, { title: "End", nodeIds: ["a", "b"] }], activeIndex: 1 },
        },
      ],
      connections: [],
    };
    const text = writeTextForm(g);
    expect(text).toContain('steps=[{"title":"Intro","nodeIds":["Number_1"]},{"title":"End","nodeIds":["Number_1","Number_2"]}]');
    const reloaded = readTextForm(text);
    const pres = reloaded.nodes.find((n) => n.name === "Presentation_1")!;

    expect(pres.init.steps).toEqual([
      { title: "Intro", nodeIds: ["Number_1"] },
      { title: "End", nodeIds: ["Number_1", "Number_2"] },
    ]);
    expect(pres.init.activeIndex).toBe(1);
  });

  it("breaks a cycle deterministically instead of hanging or throwing", () => {
    const g: SavedGraph = {
      v: 2,
      nodes: [
        { id: "a", type: "FilterNode", name: "A", x: 0, y: 0, init: {} },
        { id: "b", type: "FilterNode", name: "B", x: 10, y: 0, init: {} },
      ],
      connections: [
        { source: "a", sourceOutput: "out", target: "b", targetInput: "list" },
        { source: "b", sourceOutput: "out", target: "a", targetInput: "list" },
      ],
    };
    const text = writeTextForm(g);
    const reloaded = readTextForm(text);
    expect(reloaded.nodes.length).toBe(2);
    expect(reloaded.connections.length).toBe(2);
  });
});

describe("per-node flipped state (socketFlipStore)", () => {
  const g: SavedGraph = {
    v: 2,
    nodes: [
      { id: "d", type: "DisplayNode", name: "D", x: 0, y: 0, init: {}, flipped: true },
      { id: "e", type: "DisplayNode", name: "E", x: 40, y: 0, init: {} },
    ],
    connections: [],
  };

  it("round-trips flipped through the text form", () => {
    const reloaded = readTextForm(writeTextForm(g));
    expect(reloaded.nodes.find((n) => n.name === "D")?.flipped).toBe(true);
    // An unflipped node carries no flag (parity with collapsed — absent, not false).
    expect(reloaded.nodes.find((n) => n.name === "E")?.flipped).toBeUndefined();
  });

  it("is idempotent (second write byte-identical)", () => {
    const text1 = writeTextForm(g);
    const text2 = writeTextForm(readTextForm(text1));
    expect(text2).toBe(text1);
  });
});

describe("per-node section folds (sectionFoldStore)", () => {
  const g: SavedGraph = {
    v: 2,
    nodes: [
      { id: "c", type: "CastNode", name: "C", x: 0, y: 0, init: {}, sections: { Separators: false } },
      { id: "e", type: "DisplayNode", name: "E", x: 40, y: 0, init: {} },
    ],
    connections: [],
  };

  it("round-trips a hand fold through the text form, and a node never touched carries none", () => {
    const reloaded = readTextForm(writeTextForm(g));
    expect(reloaded.nodes.find((n) => n.name === "C")?.sections).toEqual({ Separators: false });
    expect(reloaded.nodes.find((n) => n.name === "E")?.sections).toBeUndefined();
  });
});

describe("stacking order", () => {
  // Wired A → B, so the lines run A then B; the array (the stacking order) puts B underneath.
  const g: SavedGraph = {
    v: 2,
    nodes: [
      { id: "b", type: "DisplayNode", name: "B", x: 0, y: 0, init: {} },
      { id: "a", type: "ValueInputNode", name: "A", x: 40, y: 20, init: {} },
    ],
    connections: [{ source: "a", sourceOutput: "value", target: "b", targetInput: "value" }],
  };

  it("survives the text form, whose lines run in wiring order", () => {
    const text = writeTextForm(g);
    expect(text.indexOf("A: ")).toBeLessThan(text.indexOf("B: "));
    expect(readTextForm(text).nodes.map((n) => n.name)).toEqual(["B", "A"]);
  });

  it("falls back to the line order when the positions table misses a node", () => {
    const text = writeTextForm(g).replace(/"B": \{[^}]*\},?\s*/, "");
    expect(readTextForm(text).nodes.map((n) => n.name)).toEqual(["A", "B"]);
  });
});

describe("text form: a save the core can't read is never an empty document", () => {
  const g: SavedGraph = { v: 2, nodes: [
    { id: "a", name: "note", type: "ValueInput", x: 0, y: 0, init: { mode: "text", text: "cut emoji \ud83d here" } },
  ], connections: [] } as unknown as SavedGraph;

  it("a lone surrogate in a text keeps the node, its text made well-formed", () => {
    const back = readTextForm(writeTextForm(g));
    expect(back.nodes).toHaveLength(1);
    expect(JSON.stringify(back.nodes[0].init)).toContain("cut emoji � here");
  });
});

describe("text form: a card someone else wrote keeps asking", () => {
  it("the foreign mark survives a write and read ([[B18]] safeToShare)", () => {
    const g = { v: 2, nodes: [
      { id: "a", name: "theirs", type: "Script", x: 0, y: 0, init: {}, foreign: { scripts: true, network: true, elsewhere: true } },
      { id: "b", name: "mine", type: "Script", x: 0, y: 0, init: {} },
    ], connections: [] } as unknown as SavedGraph;
    const back = readTextForm(writeTextForm(g));
    expect(back.nodes.find((n) => n.name === "theirs")?.foreign).toEqual({ scripts: true, network: true, elsewhere: true });
    expect(back.nodes.find((n) => n.name === "mine")?.foreign).toBeUndefined();
  });
});
