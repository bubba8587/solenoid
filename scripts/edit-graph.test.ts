// [[B13]] aiInScope, [[mcp-server#Editing a saved graph]], [[workspace-tree#Changes on both sides]]
// `solenoid edit`: an edit checked, merged with what the person changed since, placed and run, in one answer. What the
// server does with it on disk is `claude-plugin-smoke.mjs`'s and `agent-edit-rig.mjs`'s.
import { describe, it, expect, afterEach } from "vitest";
import { editGraph, type EditRequest } from "./edit-graph";
import { readTextForm } from "../src/graph/textForm";
import type { SavedGraph, SavedNode } from "../src/graph/persistence";
import { holdAllScripts } from "../src/graph/scriptGate";
import { docMetaStore } from "../src/graph/docMetaStore";

afterEach(() => { holdAllScripts(false); docMetaStore.setDocMeta(null); });

const graph = (cards: string, side: object = {}) => readTextForm(`${cards}\n---\n${JSON.stringify({ v: 2, ...side })}\n`);
const bill = () => graph('Price: ValueInputNode value="25"\nQty: ValueInputNode value="4"\nTotal: ArithmeticNode op="mul" a<-Price.value b<-Qty.value', {
  positions: { Price: { x: 0, y: 0 }, Qty: { x: 0, y: 300 }, Total: { x: 320, y: 0 } },
});
const edit = (base: SavedGraph, asked: Omit<EditRequest, "base" | "now">, now = base) =>
  editGraph({ base: JSON.stringify(base), now: JSON.stringify(now), ...asked }, {});
const card = (g: SavedGraph, id: string) => g.nodes.find((n) => n.id === id)!;
const set = (g: SavedGraph, id: string, value: string) => { const out = structuredClone(g); card(out, id).init.value = value; return out; };

describe("an edit to a saved graph", () => {
  it("changes only what it names, and tells the answers that moved", async () => {
    const { graph: g, told, refused } = await edit(bill(), { change: { Price: { value: "30" } } });
    expect(refused).toBeUndefined();
    expect(told).toBe("Answers now:\nPrice: 25 → 30\nTotal: 100 → 120");
    expect(card(g!, "Price").init.value).toBe("30");
    expect(g!.connections).toHaveLength(2);
    expect(g!.nodes.map((n) => [n.id, n.x, n.y])).toEqual([["Price", 0, 0], ["Qty", 0, 300], ["Total", 320, 0]]);
  });

  it("refuses a setting, input, output or choice the card doesn't have, naming the nearest", async () => {
    for (const [asked, says] of [
      [{ change: { Price: { valeu: "30" } } }, /\[Price\].*"valeu".*`value`/],
      [{ change: { Total: { "lit:zz": 3 } } }, /\[Total\].*lit:zz/],
      [{ change: { Total: { "zz<-": "Price.value" } } }, /\[Total\].*no input "zz"/],
      [{ change: { Total: { "a<-": "Price.valeu" } } }, /\[Total\].*Price\.valeu/],
      [{ change: { Total: { op: "mull" } } }, /\[Total\].*"mull".*`mul`/],
      [{ cards: ['X: ArithmeticNode opp="mul"'] }, /\[X\].*"opp".*`op`/],
    ] as const) {
      const r = await edit(bill(), asked as never);
      expect(r.graph, JSON.stringify(asked)).toBeUndefined();
      expect(r.refused).toMatch(says);
    }
  });

  it("refuses a removal another card needs by that card's name, and takes one rewired in the same call", async () => {
    await expect(edit(bill(), { remove: ["Qty"] })).rejects.toThrow(/Total takes Qty\.value.*"b<-" to null/);
    await expect(edit(bill(), { remove: ["Qtty"] })).rejects.toThrow('No card is named "Qtty"');
    const { graph: g } = await edit(bill(), { remove: ["Qty"], change: { Total: { "b<-": null, "lit:b": 2 } } });
    expect(g!.nodes.map((n) => n.id)).toEqual(["Price", "Total"]);
    expect(g!.connections).toHaveLength(1);
    expect(card(g!, "Total").literals).toMatchObject({ b: 2 });
  });

  it("a new error is told first, with its reason", async () => {
    const { told } = await edit(bill(), { change: { Qty: { value: "0" }, Total: { op: "div" } } });
    expect(told).toMatch(/^New errors, the first one causing the rest:\nTotal: #DIV\/0! /);
  });

  it("holds its scripts and network whatever the graph says of itself", async () => {
    const base = { ...graph('S: ScriptNode expr="() => 7"'), meta: { scriptsAllowed: true, networkAllowed: true } };
    const { told } = await edit(base, { change: { S: { expr: "() => 8" } } });
    expect(told).toBe("No answer changed.");
  });
});

describe("what the person changed since the model read it", () => {
  it("is kept and told, and the answers are from both", async () => {
    const now = set(bill(), "Price", "50");
    const { graph: g, told } = await edit(bill(), { change: { Qty: { value: "5" } } }, now);
    expect([card(g!, "Price").init.value, card(g!, "Qty").init.value]).toEqual(["50", "5"]);
    expect(told).toMatch(/the person changed these cards[\s\S]*Price: ValueInputNode[^\n]*value="50"/);
    expect(told).toContain("Total: 200 → 250");
    expect(told).not.toMatch(/^Qty: ValueInputNode/m);
  });

  it("refuses the same setting changed by both, and says what the person has now", async () => {
    const r = await edit(bill(), { change: { Price: { value: "7" } } }, set(bill(), "Price", "50"));
    expect(r.graph).toBeUndefined();
    expect(r.refused).toMatch(/The person changed Price/);
    expect(r.told).toContain('value="50"');
  });

  it("refuses to put back or build on a card they removed", async () => {
    const now = bill();
    now.nodes = now.nodes.filter((n) => n.id !== "Qty");
    now.connections = now.connections.filter((c) => c.source !== "Qty");
    for (const asked of [{ change: { Qty: { value: "9" } } }, { cards: ["More: ArithmeticNode a<-Qty.value"] }]) {
      const r = await edit(bill(), asked, now);
      expect(r.graph).toBeUndefined();
      expect(r.told).toMatch(/the person removed Qty\. Don't put it back/);
    }
  });
});

describe("where added cards land", () => {
  type Box = { x: number; y: number; w: number; h: number };
  const box = (n: SavedNode): Box => {
    const init = n.init as { width: number; height: number };
    return { x: n.x, y: n.y, w: init.width, h: init.height };
  };
  const over = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const covered = (g: SavedGraph, added: string[]) => added.flatMap((id) => g.nodes.filter((n) => n.id !== id && over(box(card(g, id)), box(n))).map((n) => `${id} over ${n.id}`));

  it("a connected set is one block in columns along its cables, beside what feeds it, covering nothing", async () => {
    const added = ["A", "B", "C"];
    const { graph: g } = await edit(bill(), { cards: ["C: ArithmeticNode a<-B.result b<-A.result", "A: ArithmeticNode a<-Price.value", "B: ArithmeticNode a<-A.result"] });
    expect(covered(g!, added)).toEqual([]);
    const [a, b, c] = added.map((id) => card(g!, id));
    expect(a.x).toBeGreaterThan(card(g!, "Price").x);
    expect(b.x).toBeGreaterThan(a.x);
    expect(c.x).toBeGreaterThan(b.x);
    // One block: no card already there sits among them.
    const hull = { x: a.x, y: Math.min(a.y, b.y, c.y), w: c.x + box(c).w - a.x, h: Math.max(...[a, b, c].map((n) => n.y + box(n).h)) - Math.min(a.y, b.y, c.y) };
    expect(["Price", "Qty", "Total"].filter((id) => over(hull, box(card(g!, id))))).toEqual([]);
  });

  it("past the group of the card that feeds it; one cabled to nothing goes under everything", async () => {
    const base = bill();
    base.nodes.push({ id: "G", name: "G", type: "GroupNode", x: -40, y: -60, init: { members: ["Price", "Qty", "Total"], width: 700, height: 700 } } as unknown as SavedNode);
    const { graph: g } = await edit(base, { cards: ["A: ArithmeticNode a<-Total.result", "Loose: ValueInputNode", "Loop1: ArithmeticNode a<-Loop2.result", "Loop2: ArithmeticNode a<-Loop1.result"] });
    expect(covered(g!, ["A", "Loose", "Loop1", "Loop2"])).toEqual([]);
    expect(card(g!, "A").x).toBeGreaterThanOrEqual(660);
    expect(card(g!, "Loose").y).toBeGreaterThanOrEqual(640);
  });
});
