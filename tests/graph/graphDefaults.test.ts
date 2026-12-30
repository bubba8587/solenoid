// [[B13]] aiInScope, [[mcp-server#Reading a graph]], [[canvas-interactions#Undo history]]
import { sameCard } from "../../src/graph/flow/flowHistoryDigest";
import { describe, it, expect } from "vitest";
import { fullCard, shortCard, withDefaults } from "../../src/graph/graphDefaults";
import { readTextForm, writeTextForm } from "../../src/graph/textForm";
import { validateText } from "../../src/graph/graphValidate";
import type { SavedGraph } from "../../src/graph/persistence";
import { SEEDS } from "../../src/graph/seeds";
import { shortText } from "../../src/graph/agent/editGraph";
import { plainValue, runGraph } from "../../src/graph/agent/runGraph";
import { holdAllScripts } from "../../src/graph/scriptGate";
import { docMetaStore } from "../../src/graph/docMetaStore";

/** Every example as the app saves it: a Conduit's number, say, is given when it is first built and saved from then on. */
const saves = Object.entries(SEEDS).map(([id, s]) => {
  const g = readTextForm(writeTextForm(s.graph));
  return [id, { ...g, nodes: g.nodes.map(fullCard) }] as const;
});

describe("a card with its defaults left out", () => {
  it("builds the same card again, for every card of every example, and most say less", () => {
    let cards = 0, shorter = 0;
    for (const [id, g] of saves) for (const n of g.nodes) {
      const short = shortCard(n);
      expect(sameCard(fullCard(short), n), `${id} ${n.id}`).toBe(true);
      cards++;
      if (JSON.stringify(short).length < JSON.stringify(n).length) shorter++;
    }
    expect(shorter / cards).toBeGreaterThan(0.8);
  });

  it("says what a card does even at its default, a filter's test among it", () => {
    const line = (l: string) => shortCard(readTextForm(`${l}\n---\n{"v":2}\n`).nodes[0]).init;
    expect(line("T: ArithmeticNode").op).toBe("mul");
    expect(line('F: FilterFrameNode str:column0="Region" str:value0="West"').condConfig).toEqual({ 0: { op: "eq" } });
    // A filter saved as "greater than" reads back as one.
    expect(line('F: FilterFrameNode str:column0="N" str:value0="60" condConfig={"0":{"op":"gt"}}').condConfig).toEqual({ 0: { op: "gt" } });
  });

  it("a graph of short cards fills in to the graph itself, a card already held staying as written", () => {
    for (const [id, g] of saves) {
      const back = withDefaults({ ...g, nodes: g.nodes.map(shortCard) }, { ...g, nodes: [] });
      expect(back.nodes.filter((n, i) => !sameCard(n, g.nodes[i])).map((n) => n.id), id).toEqual([]);
      expect(back.connections, id).toHaveLength(g.connections.length);
    }
    const bare = { id: "V", name: "V", type: "ValueInputNode", x: 0, y: 0, init: { value: "3" } };
    const g = { v: 2, nodes: [bare], connections: [] } as unknown as SavedGraph;
    expect(withDefaults(g, g).nodes[0].init).toEqual({ value: "3" });
    expect(withDefaults(g, { ...g, nodes: [] }).nodes[0].init).toMatchObject({ value: "3", op: "number" });
  });
});

describe("the text a model reads", () => {
  // A warning of a cycle (null-and-logical) doesn't stop it.
  it.each(["getting-started", "null-and-logical", "table-verbs", "computed-columns", "planners", "dimensional-flow"])("%s runs to the save's answers", async (id) => {
    const answers = async (g: unknown) => plainValue(await runGraph(g as Parameters<typeof runGraph>[0], { byName: true, untrusted: true })) as Record<string, unknown>;
    // A note's text carries an id made anew each run.
    const plain = (v: unknown) => JSON.parse(JSON.stringify(v, (k, x: unknown) => (k === "sourceId" ? undefined : x))) as unknown;
    try {
      const { graph } = validateText(shortText(SEEDS[id].graph));
      const want = plain(await answers(readTextForm(writeTextForm(SEEDS[id].graph))));
      expect(plain(await answers(graph))).toEqual(want);
      expect(Object.keys(want as object).length).toBe(SEEDS[id].graph.nodes.length);
    } finally { holdAllScripts(false); docMetaStore.setDocMeta(null); }
  });

  it("leaves out the layout, measured sizes and defaults", () => {
    // A group's size is the person's own, so it stays.
    const text = shortText(SEEDS["getting-started"].graph).split("\n").filter((l) => !l.includes("GroupNode")).join("\n");
    expect(text).not.toMatch(/positions|width=|height=|lit:\{\}|foreign/);
  });
});
