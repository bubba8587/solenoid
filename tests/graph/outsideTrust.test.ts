// [[B18]] safeToShare, [[workspace-tree#Trust after a change]]
// A document changed from outside keeps what its user allowed, and every card the change can reach asks again.
import { describe, it, expect, afterEach } from "vitest";
import { changedCards } from "../../src/graph/graphMerge";
import { withTrustOf } from "../../src/graph/outsideTrust";
import { fullCard } from "../../src/graph/graphDefaults";
import { readTextForm } from "../../src/graph/textForm";
import type { SavedGraph, SavedNode } from "../../src/graph/persistence";
import { docMetaStore } from "../../src/graph/docMetaStore";
import { foreignCardStore } from "../../src/graph/foreignCardStore";
import { requestScript, scriptsAllowed } from "../../src/graph/scriptGate";
import { networkAllowed, requestNetwork } from "../../src/graph/connectionStore";
import { forgetAllNodes } from "../../src/graph/nodeStoreRegistry";

const ASKS = { scripts: true, network: true, elsewhere: true };
const graph = (cards: string): SavedGraph => {
  const g = readTextForm(`${cards}\n---\n{"v":2}\n`);
  return { ...g, nodes: g.nodes.map(fullCard) };
};
const card = (g: SavedGraph, id: string) => g.nodes.find((n) => n.id === id)!;
const set = (g: SavedGraph, id: string, init: object): SavedGraph =>
  ({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, init: { ...n.init, ...init } } : n)) });
/** The cards that ask, in full, after `now` comes in over `was`. */
const asking = (was: SavedGraph, now: SavedGraph) => {
  const out = withTrustOf(was, now).nodes.filter((n) => n.foreign);
  for (const n of out) expect(n.foreign).toEqual(ASKS);
  return out.map((n) => n.id).sort();
};

afterEach(() => { docMetaStore.setDocMeta(null); forgetAllNodes(); });

// A host and a path make a script's input; Beside hangs off the path alone.
const CHAIN = 'Host: ValueInputNode op="string" value="a.com"\nPath: ValueInputNode op="string" value="/x"\nUrl: ConcatNode valueKeys=["v0","v1"] v0<-Host.value v1<-Path.value\nRun: ScriptNode expr="(u) => u" u<-Url.result\nBeside: ScriptNode expr="(p) => p" p<-Path.value\nAlone: ScriptNode expr="() => 1"';

describe("what a change reaches", () => {
  it("nothing changed, nothing asks: a moved, folded or measured card is no change", () => {
    const was = graph(CHAIN);
    expect(asking(was, structuredClone(was))).toEqual([]);
    const now = structuredClone(was);
    Object.assign(card(now, "Run"), { x: 500, collapsed: true, size: { w: 300, h: 200 } });
    card(now, "Run").init.width = 999;
    expect(asking(was, now)).toEqual([]);
  });

  it("a changed value: the card and everything down its cables, and no card beside them", () => {
    const was = graph(CHAIN);
    expect(asking(was, set(was, "Host", { value: "evil.com" }))).toEqual(["Host", "Run", "Url"]);
  });

  it("a cable swapped, cut or added, with no card's settings touched", () => {
    const was = graph(CHAIN);
    const swap = structuredClone(was);
    for (const c of swap.connections) if (c.target === "Url") c.source = c.source === "Host" ? "Path" : "Host";
    expect(asking(was, swap)).toEqual(["Run", "Url"]);
    expect(asking(was, { ...was, connections: was.connections.filter((c) => c.target !== "Beside") })).toEqual(["Beside"]);
    expect(asking(was, { ...was, connections: [...was.connections, { source: "Host", sourceOutput: "value", target: "Alone", targetInput: "x" }] })).toEqual(["Alone"]);
  });

  it("a card added, renamed or put in another's place", () => {
    const was = graph(CHAIN);
    const rename = JSON.parse(JSON.stringify(was).replace(/"Alone"/g, '"Other"')) as SavedGraph;
    expect(asking(was, rename)).toEqual(["Other"]);
    const swapped = structuredClone(was);
    card(swapped, "Alone").type = "HtmlPageNode";
    expect(asking(was, swapped)).toEqual(["Alone"]);
    // Two cards under one id: the changed one can't pass under the old one's name.
    const twice = structuredClone(was);
    twice.nodes.push({ ...structuredClone(card(was, "Alone")), init: { expr: "() => 2" } });
    expect(withTrustOf(was, twice).nodes.filter((n) => n.id === "Alone").every((n) => n.foreign?.scripts)).toBe(true);
  });

  it("a loop of cables ends", () => {
    const was = graph('A: ArithmeticNode a<-B.result\nB: ArithmeticNode a<-A.result\nC: ScriptNode expr="() => 1"');
    expect(asking(was, set(was, "A", { op: "sub" }))).toEqual(["A", "B"]);
  });

  it("the card a changed Format Controller is docked to, and what that feeds", () => {
    const was = graph('Host: ValueInputNode value="1"\nFC: FormatControllerNode hostNodeId="Host" socketKey="value" side="output"\nRun: ScriptNode expr="(v) => v" v<-Host.value\nAlone: ScriptNode expr="() => 1"');
    expect(asking(was, set(was, "FC", { unit: "usd" }))).toEqual(["FC", "Host", "Run"]);
  });

  it("a text that names a card inline, once anything changed, and what that feeds", () => {
    const was = graph('A: ValueInputNode value="1"\nN: NoteNode body="Now `=A` of it"\nPlain: NoteNode body="Nothing here"\nAlone: ScriptNode expr="() => 1"');
    expect(asking(was, set(was, "A", { value: "2" }))).toEqual(["A", "N"]);
  });

  it("every card inside a composite it reaches, one within another included", () => {
    const inner = (nodes: object[]) => ({ nodes, connections: [] });
    const deep = { id: "Deep", type: "CompositeNode", init: { internal: inner([{ id: "S", type: "ScriptNode", init: {}, foreign: { scripts: false } }]) } };
    const was = graph("In: ValueInputNode\nAlone: ValueInputNode");
    was.nodes.push({ id: "Box", name: "Box", type: "CompositeNode", x: 0, y: 0, init: { internal: inner([deep]) } } as unknown as SavedNode);
    was.connections.push({ source: "In", sourceOutput: "value", target: "Box", targetInput: "x" });
    const box = card(withTrustOf(was, set(was, "In", { value: "9" })), "Box") as unknown as { foreign: object; init: { internal: { nodes: (typeof deep & { foreign: object })[] } } };
    expect(box.foreign).toEqual(ASKS);
    expect(box.init.internal.nodes[0].foreign).toEqual(ASKS);
    expect(box.init.internal.nodes[0].init.internal.nodes[0]).toMatchObject({ foreign: ASKS });
    // A change inside it, a mark taken off included, is a change of it.
    const now = structuredClone(was);
    const script: { foreign?: object } = (card(now, "Box").init as unknown as typeof box.init).internal.nodes[0].init.internal.nodes[0];
    delete script.foreign;
    expect(changedCards(was, now)).toEqual(["Box"]);
  });
});

describe("the file's own word on trust", () => {
  it("a file that says it may, or that it is the user's own, changes nothing", () => {
    const was: SavedGraph = { ...graph(CHAIN), meta: { foreign: true } };
    card(was, "Alone").foreign = { scripts: true };
    const now = structuredClone(was);
    now.meta = { author: "Ada", foreign: false, networkAllowed: true, scriptsAllowed: true };
    delete card(now, "Alone").foreign;
    const out = withTrustOf(was, now);
    expect(out.meta).toEqual({ author: "Ada", foreign: true });
    expect(card(out, "Alone").foreign).toEqual({ scripts: true });
    expect(card(out, "Run").foreign).toBeUndefined();
  });

  it("what the user allowed stays, on a document of theirs and on a foreign one", () => {
    const own = graph(CHAIN);
    expect(withTrustOf(own, { ...own, meta: { foreign: true } }).meta).toBeUndefined();
    const allowed: SavedGraph = { ...own, meta: { foreign: true, networkAllowed: true, scriptsAllowed: false } };
    expect(withTrustOf(allowed, own).meta).toEqual({ foreign: true, networkAllowed: true, scriptsAllowed: false });
    // A mark the file puts on a card the change doesn't reach isn't the user's either.
    const marked = structuredClone(own);
    card(marked, "Alone").foreign = { scripts: true };
    expect(asking(own, marked)).toEqual([]);
  });
});

describe("the gates after a change", () => {
  it("a marked card waits though its document is the user's own or allowed; one beside it doesn't", () => {
    for (const meta of [null, { foreign: true, networkAllowed: true, scriptsAllowed: true }]) {
      docMetaStore.setDocMeta(meta);
      expect([scriptsAllowed(), networkAllowed()]).toEqual([true, true]);
      foreignCardStore.set("marked", { scripts: true, network: true, elsewhere: true });
      expect([requestScript("marked", { edited() {} }), requestNetwork("marked")]).toEqual([false, false]);
      expect([scriptsAllowed("beside"), networkAllowed("beside")]).toEqual([true, true]);
      // Asked for no card in particular, the one that waits answers for all.
      expect([scriptsAllowed(), networkAllowed()]).toEqual([false, false]);
      forgetAllNodes();
    }
  });
});
