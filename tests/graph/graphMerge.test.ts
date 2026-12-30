// [[B13]] aiInScope, [[workspace-tree#Changes on both sides]]
// Two versions of one graph make one with every change of both; what can't both stand is a clash, and the person's stays.
import { describe, it, expect } from "vitest";
import { connKey, chosenInit, sameCard } from "../../src/graph/flow/flowHistoryDigest";
import { mergeGraphs } from "../../src/graph/graphMerge";
import { fullCard, withDefaults } from "../../src/graph/graphDefaults";
import { readTextForm, writeTextForm } from "../../src/graph/textForm";
import type { SavedGraph, SavedNode } from "../../src/graph/persistence";
import { SEEDS } from "../../src/graph/seeds";
import { fuzzRuns, fuzzSeed, fuzzSeeds } from "./fuzzDepth";
import { mulberry32 } from "../../src/graph/monteCarlo";

/** A save as the app writes it: every setting said, each card's id its name. */
const saved = (g: SavedGraph): SavedGraph => { const r = readTextForm(writeTextForm(g)); return { ...r, nodes: r.nodes.map(fullCard) }; };
const graph = (cards: string, side: object = {}) => saved(readTextForm(`${cards}\n---\n${JSON.stringify({ v: 2, ...side })}\n`));
const card = (g: SavedGraph, id: string) => g.nodes.find((n) => n.id === id)!;
const cables = (g: SavedGraph) => g.connections.map(connKey);
const json = (v: unknown) => JSON.stringify(v);
const same = (a?: boolean, b?: boolean) => !!a === !!b;

/** What `side` changed since `base` that `merged` doesn't hold. */
function lost(base: SavedGraph, side: SavedGraph, merged: SavedGraph): string[] {
  const out: string[] = [];
  const has = new Map(merged.nodes.map((n) => [n.id, n])), was = new Map(base.nodes.map((n) => [n.id, n]));
  const still = new Set(side.nodes.map((n) => n.id));
  for (const n of base.nodes) if (!still.has(n.id) && has.has(n.id)) out.push(`${n.id} is back`);
  for (const n of side.nodes) {
    const b = was.get(n.id), m = has.get(n.id);
    if (!b) { if (!m || !sameCard(m, n)) out.push(`${n.id} isn't added`); continue; }
    for (const [what, of] of [["init", chosenInit], ["lit", (x: SavedNode) => x.literals ?? {}], ["str", (x: SavedNode) => x.stringLiterals ?? {}]] as const) {
      const now = of(n) as Record<string, unknown>, then = of(b) as Record<string, unknown>;
      for (const k of Object.keys(now)) if (json(now[k]) !== json(then[k]) && (!m || json((of(m) as Record<string, unknown>)[k]) !== json(now[k]))) out.push(`${n.id} ${what} ${k}`);
    }
  }
  const old = new Set(cables(base)), now = new Set(cables(side)), got = new Set(cables(merged));
  for (const c of now) if (!old.has(c) && !got.has(c)) out.push(`cable ${c}`);
  for (const c of old) if (!now.has(c) && got.has(c)) out.push(`cable back ${c}`);
  for (const n of side.nodes) if (was.has(n.id) && has.has(n.id) && !same(n.collapsed, was.get(n.id)!.collapsed) && !same(has.get(n.id)!.collapsed, n.collapsed)) out.push(`${n.id} fold`);
  for (const f of side.frameFormats ?? []) if (has.has(f.nodeId) && !(base.frameFormats ?? []).some((x) => json(x) === json(f)) && !(merged.frameFormats ?? []).some((x) => json(x) === json(f))) out.push(`${f.nodeId} format`);
  const said = new Set((base.comments ?? []).map(json));
  for (const c of side.comments ?? []) if (!said.has(json(c)) && has.has(c.nodeId) && !(merged.comments ?? []).some((x) => json(x) === json(c))) out.push("comment");
  return out;
}

/** A few edits a person or a model makes, on cards picked by `rnd`. */
function edited(g: SavedGraph, rnd: () => number, tag: string): SavedGraph {
  const out = structuredClone(g);
  const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)];
  for (let i = 0; i < 4; i++) {
    const n = pick(out.nodes);
    if (!n) break;
    switch (Math.floor(rnd() * 10)) {
      case 0: n.init = { ...n.init, label: `${tag} ${i}` }; break;
      case 1: { const k = Object.keys(n.literals ?? {}); if (k.length) n.literals = { ...n.literals, [pick(k)]: Math.floor(rnd() * 1e6) }; break; }
      case 2: { const k = Object.keys(n.stringLiterals ?? {}); if (k.length) n.stringLiterals = { ...n.stringLiterals, [pick(k)]: `${tag}${i}` }; break; }
      case 3: if (out.connections.length) out.connections.splice(Math.floor(rnd() * out.connections.length), 1); break;
      case 4: {
        const id = `${tag}${i}`;
        out.nodes.push(fullCard({ id, name: id, type: "ArithmeticNode", x: 0, y: 0, init: { op: "mul" } } as SavedNode));
        const from = pick(out.connections);
        if (from) out.connections.push({ source: from.source, sourceOutput: from.sourceOutput, target: id, targetInput: "a" });
        break;
      }
      case 5: out.nodes = out.nodes.filter((x) => x !== n); out.connections = out.connections.filter((c) => c.source !== n.id && c.target !== n.id); out.comments = out.comments?.filter((c) => c.nodeId !== n.id); break;
      case 6: n.x += 10; n.init = { ...n.init, label: `${tag} moved` }; break;
      case 7: out.comments = [...(out.comments ?? []), { id: `${tag}${i}`, nodeId: n.id, author: tag, text: "?", resolved: false }]; break;
      case 8: n.collapsed = !n.collapsed; break;
      case 9: out.frameFormats = [...(out.frameFormats ?? []), { nodeId: n.id, column: `${tag}${i}`, ann: { format: "auto", unit: "km" } }]; break;
    }
  }
  return out;
}

describe("changes on both sides, over random edits of the examples", () => {
  const bases = Object.entries(fuzzSeeds(SEEDS)).map(([id, s]) => [id, saved(s.graph)] as const);

  it("with no clash every change of both is there; a clash is a card both sides touched", () => {
    const rnd = mulberry32(fuzzSeed(20261230, "graphMerge"));
    let clean = 0, clashed = 0;
    for (const [id, base] of bases) for (let k = 0; k < fuzzRuns(25); k++) {
      const person = edited(base, rnd, "Mine"), other = edited(base, rnd, "Theirs");
      const { graph: merged, clash } = mergeGraphs(base, person, other);
      const live = new Set(merged.nodes.map((n) => n.id));
      const fed = merged.connections.map((c) => `${c.target}.${c.targetInput}`);
      expect(new Set(fed).size, `${id} ${k}: an input fed twice`).toBe(fed.length);
      expect(merged.connections.every((c) => live.has(c.source) && live.has(c.target)), `${id} ${k}: a cable to no card`).toBe(true);
      if (clash.length) {
        clashed++;
        // Each still on the person's canvas is as they have it.
        for (const c of clash) if (live.has(c)) expect(sameCard(card(merged, c), card(person, c)), `${id} ${k}: ${c}`).toBe(true);
        continue;
      }
      clean++;
      expect([...lost(base, person, merged), ...lost(base, other, merged)], `${id} ${k}`).toEqual([]);
    }
    expect(clean).toBeGreaterThan(100);
    expect(clashed).toBeGreaterThan(5);
  });

  it("a side that changed nothing gives the other side", () => {
    const rnd = mulberry32(fuzzSeed(7, "graphMerge one side"));
    for (const [id, base] of bases) {
      const side = edited(base, rnd, "Only");
      for (const m of [mergeGraphs(base, base, side), mergeGraphs(base, side, base)]) {
        expect(m.clash, id).toEqual([]);
        expect(lost(base, side, m.graph), id).toEqual([]);
        expect(m.graph.nodes.map((n) => n.id).sort(), id).toEqual(side.nodes.map((n) => n.id).sort());
        for (const n of side.nodes) expect([card(m.graph, n.id).x, card(m.graph, n.id).y], id).toEqual([n.x, n.y]);
        expect(cables(m.graph).sort(), id).toEqual(cables(side).sort());
      }
    }
  });
});

describe("what can't both stand", () => {
  const base = () => graph('A: ValueInputNode value="1"\nB: ValueInputNode value="2"\nT: ArithmeticNode op="add" lit:a=0 lit:b=0');
  const on = (id: string, fields: object) => { const g = base(); const n = card(g, id); n.init = { ...n.init, ...fields }; return g; };
  const wired = (from: string, input: string) => { const g = base(); g.connections = [{ source: from, sourceOutput: "value", target: "T", targetInput: input }]; return g; };
  const lit = (k: string, v: number) => { const g = base(); card(g, "T").literals = { ...card(g, "T").literals, [k]: v }; return g; };

  it("one setting set to two things is the person's", () => {
    const m = mergeGraphs(base(), on("A", { value: "5" }), on("A", { value: "7" }));
    expect(m.clash).toEqual(["A"]);
    expect(card(m.graph, "A").init.value).toBe("5");
    expect(mergeGraphs(base(), on("A", { value: "5" }), on("A", { value: "5" })).clash).toEqual([]);
  });

  it("two settings of one card both stand", () => {
    const m = mergeGraphs(base(), lit("a", 3), lit("b", 4));
    expect(m.clash).toEqual([]);
    expect(card(m.graph, "T").literals).toEqual({ a: 3, b: 4 });
  });

  it("one input fed two ways keeps the person's cable alone; two inputs keep both", () => {
    const m = mergeGraphs(base(), wired("A", "a"), wired("B", "a"));
    expect(m.clash).toEqual(["T"]);
    expect(m.graph.connections).toEqual(wired("A", "a").connections);
    const both = mergeGraphs(base(), wired("A", "a"), wired("B", "b"));
    expect(both.clash).toEqual([]);
    expect(both.graph.connections).toHaveLength(2);
  });

  it("an operation moves the card's settings with it, so only a title stands beside a new one", () => {
    for (const [p, o] of [[on("T", { op: "mul" }), lit("b", 4)], [lit("b", 4), on("T", { op: "mul" })]]) {
      const m = mergeGraphs(base(), p, o);
      expect(m.clash).toEqual(["T"]);
      expect(sameCard(card(m.graph, "T"), card(p, "T"))).toBe(true);
    }
    const m = mergeGraphs(base(), on("T", { label: "Total" }), on("T", { op: "mul" }));
    expect(m.clash).toEqual([]);
    expect(card(m.graph, "T").init).toMatchObject({ label: "Total", op: "mul" });
  });

  it("a card one side removed and the other changed: the person's say stands either way", () => {
    const without = () => { const g = base(); g.nodes = g.nodes.filter((n) => n.id !== "A"); return g; };
    const kept = mergeGraphs(base(), on("A", { value: "5" }), without());
    expect(kept.clash).toEqual(["A"]);
    expect(card(kept.graph, "A").init.value).toBe("5");
    const gone = mergeGraphs(base(), without(), on("A", { value: "5" }));
    expect(gone.clash).toEqual(["A"]);
    expect(card(gone.graph, "A")).toBeUndefined();
    // Cabled to by the other side, or commented on, it is a clash too, and stays removed.
    const noted = base();
    noted.comments = [{ id: "c", nodeId: "A", author: "", text: "Why?", resolved: false }];
    const silent = mergeGraphs(base(), without(), noted);
    expect([silent.clash, silent.graph.comments]).toEqual([["A"], undefined]);
    const cabled = mergeGraphs(base(), without(), wired("A", "a"));
    expect(cabled.clash).toEqual(["A"]);
    expect(cabled.graph.connections).toEqual([]);
  });

  it("a card the other side removed stays with its cables once the person cabled it on or set it", () => {
    const without = (g: SavedGraph, id: string) => ({ ...g, nodes: g.nodes.filter((n) => n.id !== id), connections: g.connections.filter((c) => c.source !== id && c.target !== id) });
    const on1 = mergeGraphs(base(), wired("A", "a"), without(base(), "A"));
    expect(on1.clash).toEqual(["A"]);
    expect(on1.graph.connections).toEqual(wired("A", "a").connections);
    // Set by the person: the cable that was there before stays too.
    const set = wired("A", "a");
    card(set, "T").literals = { a: 0, b: 5 };
    const on2 = mergeGraphs(wired("A", "a"), set, without(wired("A", "a"), "T"));
    expect(on2.clash).toEqual(["T"]);
    expect(card(on2.graph, "T").literals).toEqual({ a: 0, b: 5 });
    expect(on2.graph.connections).toEqual(set.connections);
  });

  it("a cable made for an operation the other side changed is a clash, whichever side made it", () => {
    const g = (op: string, cable = "") => graph(`A: ValueInputNode value="5"\nS: SeriesNode op="${op}"${cable}`);
    const cabled = g("range", " step<-A.value");
    const m = mergeGraphs(g("range"), cabled, g("linspace"));
    expect(m.clash).toEqual(["S"]);
    expect([card(m.graph, "S").init.op, m.graph.connections]).toEqual(["range", cabled.connections]);
    const back = mergeGraphs(g("range"), g("linspace"), cabled);
    expect(back.clash).toEqual(["S"]);
    expect([card(back.graph, "S").init.op, back.graph.connections]).toEqual(["linspace", []]);
  });

  it("where a card sits is the person's when both moved it, and a measured size is no change", () => {
    const moved = (x: number) => { const g = base(); card(g, "A").x = x; return g; };
    expect(card(mergeGraphs(base(), moved(50), moved(90)).graph, "A").x).toBe(50);
    expect(card(mergeGraphs(base(), base(), moved(90)).graph, "A").x).toBe(90);
    expect(mergeGraphs(base(), on("A", { width: 111 }), on("A", { width: 222 })).clash).toEqual([]);
  });

  it("group members both sides add and take merge", () => {
    const g = (members: string[]) => { const x = graph('A: ValueInputNode\nB: ValueInputNode\nC: ValueInputNode\nG: GroupNode'); card(x, "G").init.members = members; return x; };
    const m = mergeGraphs(g(["A"]), g(["A", "B"]), g(["C"]));
    expect(m.clash).toEqual([]);
    expect(card(m.graph, "G").init.members).toEqual(["B", "C"]);
  });
});

describe("changes of both that were once lost", () => {
  it("a setting the other side cleared stays cleared beside the person's own change", () => {
    const base = graph('E: ExpressionNode expr="a+1" varUnits={"a":"km"}');
    const person = structuredClone(base), other = structuredClone(base);
    card(person, "E").init.label = "Mine";
    delete card(other, "E").init.varUnits;
    for (const m of [mergeGraphs(base, person, other), mergeGraphs(base, other, person)]) {
      expect(m.clash).toEqual([]);
      expect(card(m.graph, "E").init.label).toBe("Mine");
      expect(card(m.graph, "E").init).not.toHaveProperty("varUnits");
    }
  });

  it("a comment or a column's format both changed is there once, as the person has it", () => {
    const g = (text: string, unit: string): SavedGraph => ({
      ...graph("A: FrameInputNode"), comments: [{ id: "c", nodeId: "A", author: "", text, resolved: false }],
      frameFormats: [{ nodeId: "A", column: "x", ann: { format: "auto", unit } }],
    }) as SavedGraph;
    const both = mergeGraphs(g("Old", "km"), g("Mine", "mi"), g("Theirs", "m")).graph;
    expect(both.comments!.map((c) => c.text)).toEqual(["Mine"]);
    expect(both.frameFormats!.map((f) => f.ann.unit)).toEqual(["mi"]);
    const theirs = mergeGraphs(g("Old", "km"), g("Old", "km"), g("Theirs", "m")).graph;
    expect([theirs.comments![0].text, theirs.frameFormats![0].ann.unit]).toEqual(["Theirs", "m"]);
  });

  it("a fold, a flip or a section only the other side changed comes in; the person's own stands", () => {
    const base = graph("A: ValueInputNode");
    const look = (o: Partial<SavedNode>) => ({ ...base, nodes: [{ ...base.nodes[0], ...o }] });
    const folded = look({ collapsed: true, flipped: true, sections: { Format: true }, size: { w: 300, h: 200 } });
    expect(card(mergeGraphs(base, base, folded).graph, "A")).toEqual(folded.nodes[0]);
    // Opened again by the other side, it opens.
    expect(card(mergeGraphs(folded, folded, base).graph, "A")).toEqual(base.nodes[0]);
    expect(card(mergeGraphs(base, look({ sections: { Format: false } }), folded).graph, "A")).toMatchObject({ collapsed: true, sections: { Format: false } });
  });

  it("a Conduit saved with no number merges with itself, and can be removed", () => {
    const g = readTextForm('C: ConduitNode\n---\n{"v":2}\n'), none = { ...g, nodes: [] }, read = () => withDefaults(g, none);
    expect(mergeGraphs(read(), read(), read()).clash).toEqual([]);
    for (const m of [mergeGraphs(read(), read(), none), mergeGraphs(read(), none, read())]) expect([m.clash, m.graph.nodes]).toEqual([[], []]);
    // The canvas gave its own a number and a name; the file never had them.
    const live = { ...read(), nodes: read().nodes.map((n) => ({ ...n, init: { ...n.init, seq: 4, label: "Conduit 4" } })) };
    for (const m of [mergeGraphs(read(), live, none), mergeGraphs(live, none, read())]) expect([m.clash, m.graph.nodes]).toEqual([[], []]);
  });

  it("a card that comes back takes back its cables, and no input is fed twice", () => {
    const base = graph('A: ValueInputNode value="1"\nB: ValueInputNode value="2"\nT: ArithmeticNode op="add" a<-A.value');
    const person = structuredClone(base), other = graph('B: ValueInputNode value="2"\nT: ArithmeticNode op="add" a<-B.value');
    card(person, "A").init.value = "5";
    const m = mergeGraphs(base, person, other);
    expect(m.clash).toContain("A");
    expect(card(m.graph, "A").init.value).toBe("5");
    expect(m.graph.connections.filter((c) => c.target === "T" && c.targetInput === "a")).toHaveLength(1);
  });

  it("a card kept as the person has it keeps what feeds it, however far back", () => {
    const base = graph('A: ValueInputNode value="1"\nB: ArithmeticNode op="add" a<-A.value\nC: ArithmeticNode op="add" a<-B.result\nD: ArithmeticNode op="add" lit:b=1 a<-C.result');
    const person = structuredClone(base);
    card(person, "D").literals = { a: 0, b: 7 };
    const none = { ...base, nodes: [], connections: [] };
    const m = mergeGraphs(base, person, none);
    expect(m.graph.nodes.map((n) => n.id)).toEqual(["A", "B", "C", "D"]);
    expect(cables(m.graph)).toEqual(cables(base));
    expect(m.clash.sort()).toEqual(["A", "B", "C", "D"]);
  });

  it("a cable into an input the other side's new formula or rows took away is a clash", () => {
    const from = (card: string, cable = "") => graph(`P: ValueInputNode value="3"\n${card}${cable}`);
    for (const [was, now, cable] of [
      ['E: ExpressionNode expr="a + b"', 'E: ExpressionNode expr="a + c"', " b<-P.value"],
      ['E: ConcatNode valueKeys=["v0","v1"]', 'E: ConcatNode valueKeys=["v0"]', " v1<-P.value"],
    ]) {
      const kept = mergeGraphs(from(was), from(was, cable), from(now));
      expect([kept.clash, cables(kept.graph)], was).toEqual([["E"], cables(from(was, cable))]);
      const theirs = mergeGraphs(from(was), from(now), from(was, cable));
      expect([theirs.clash, theirs.graph.connections], was).toEqual([["E"], []]);
    }
  });
});
