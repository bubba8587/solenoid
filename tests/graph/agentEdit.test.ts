// [[B13]] aiInScope, [[mcp-server#Editing a graph]], [[workspace-tree#Changes on both sides]]
// An AI app's edit checked, merged with what the person changed since, placed and run, in one answer. What the app does
// with it is `agentTools.test.ts`'s; the whole of it, running, `agent-edit-rig.mjs`'s.
import { describe, it, expect, afterEach } from "vitest";
import { CUT } from "../../src/graph/agent/cut";
import { editGraph, readableText, type EditRequest } from "../../src/graph/agent/editGraph";
import { parseFrameSource } from "../../src/graph/frame";
import { SEEDS } from "../../src/graph/seeds";
import { readTextForm } from "../../src/graph/textForm";
import type { SavedGraph, SavedNode } from "../../src/graph/persistence";
import { holdAllScripts } from "../../src/graph/scriptGate";
import { docMetaStore } from "../../src/graph/docMetaStore";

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

  it("refuses to clear a setting, a field or an input the card doesn't have", async () => {
    await expect(edit(bill(), { change: { Price: { valeu: null } } })).rejects.toThrow(/Price has no setting "valeu".*value/);
    for (const key of ["lit:zz", "str:zz", "zz<-"]) await expect(edit(bill(), { change: { Total: { [key]: null } } }), key).rejects.toThrow('Total has no input "zz"');
    const { graph: g } = await edit(bill(), { change: { Price: { value: null }, Total: { "a<-": null } } });
    expect(card(g!, "Price").init.value).toBe("0");
    expect(g!.connections.map((c) => c.targetInput)).toEqual(["b"]);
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

  it("where both set one thing theirs stands, the rest goes in, and the answer says so", async () => {
    const { graph: g, told, refused } = await edit(bill(), { change: { Price: { value: "7" }, Qty: { value: "5" } } }, set(bill(), "Price", "50"));
    expect(refused).toBeUndefined();
    expect([card(g!, "Price").init.value, card(g!, "Qty").init.value]).toEqual(["50", "5"]);
    expect(told).toMatch(/^Left out: your change to Price, /);
    expect(told).toContain('value="50"');
    expect(told).toContain("Total: 200 → 250");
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

describe("undoing edits the person went on from", () => {
  it("takes the edits out, keeps the person's change, and brings the edits back", async () => {
    const g = (price: string, times: number, more = "") => graph(`P: ValueInputNode value="${price}"\nT: ArithmeticNode op="mul" lit:b=${times} a<-P.value${more}`);
    const more = "\nN: ArithmeticNode a<-T.result", ask = (base: SavedGraph, now: SavedGraph, back: SavedGraph) =>
      editGraph({ base: JSON.stringify(base), now: JSON.stringify(now), back: JSON.stringify(back) }, {});
    const now = g("5", 9, more);
    const undone = (await ask(g("1", 9, more), now, g("1", 2))).graph!;
    expect(undone.nodes.map((n) => n.id)).toEqual(["P", "T"]);
    expect([card(undone, "P").init.value, card(undone, "T").literals!.b]).toEqual(["5", 2]);
    const again = (await ask(undone, undone, now)).graph!;
    expect(again.nodes.map((n) => n.id)).toEqual(["P", "T", "N"]);
    expect([card(again, "P").init.value, card(again, "T").literals!.b]).toEqual(["5", 9]);
  });

  it("a fault that was there before the edits doesn't stop it", async () => {
    const g = (k: number, op = "mul") => graph(`P: ValueInputNode value="1"\nT: ArithmeticNode op="${op}" lit:b=${k} a<-P.value`);
    const undo = (base: SavedGraph, back: SavedGraph) => editGraph({ base: JSON.stringify(base), now: JSON.stringify(base), back: JSON.stringify(back) }, {});
    const { graph: undone, refused } = await undo(g(9), g(2, "nonsense"));
    expect(refused).toBeUndefined();
    expect(card(undone!, "T").literals!.b).toBe(2);
  });
});

describe("rows of a Frame Input's own table", () => {
  const table = [
    { name: "Region", type: "string", values: ["West", "East", " west", ""] },
    { name: "Day", type: "date", values: ["2026-01-05", "2026-02-01", "2026-01-05", ""] },
    { name: "Amount", type: "number", values: ["1200", "50.0", "7", ""] },
    { name: "Twice", type: "number", expr: "@Amount * 2", values: [] },
  ];
  const sales = () => graph(`S: FrameInputNode frameText=${JSON.stringify(JSON.stringify(table))}\nV: ValueInputNode`);
  const rows = async (asked: object) => {
    const { graph: g } = await edit(sales(), { rows: { S: asked } });
    const cols = parseFrameSource(card(g!, "S").init.frameText as string);
    expect(cols.map((c) => c.expr)).toEqual([undefined, undefined, undefined, "@Amount * 2"]);
    return cols.slice(0, 3).map((c) => c.cells);
  };
  const amounts = async (where: object) => (await rows({ set: [{ where, to: { Amount: 1 } }] }))[2];

  it("rows are found in the table as it was read, then set, removed and added, blank where nothing is given", async () => {
    expect(await rows({ set: [{ row: 1, to: { Amount: 2 } }, { row: 4, to: { Region: "N" } }], remove: [2, { Region: "west" }], add: [{ Region: 'A,"b"\nc' }, { Amount: 3 }] }))
      .toEqual([["N", 'A,"b"\nc', ""], ["", "", ""], ["", "", "3"]]);
    const swap = await rows({ set: [{ where: { Region: "East" }, to: { Region: "West" } }, { where: { Region: "West" }, to: { Region: "East" } }] });
    expect(swap[0]).toEqual(["East", "West", "East", ""]);
  });

  it("where finds every row holding all it names: text whatever its case, a number by value, a date however written", async () => {
    expect(await amounts({ Region: "WEST" })).toEqual(["1", "50.0", "1", ""]);
    expect(await amounts({ Region: "West", Amount: 7 })).toEqual(["1200", "50.0", "1", ""]);
    expect(await amounts({ Amount: 50 })).toEqual(["1200", "1", "7", ""]);
    expect(await amounts({ Amount: "1,200" })).toEqual(["1", "50.0", "7", ""]);
    expect(await amounts({ Day: "1 Feb 2026" })).toEqual(["1200", "1", "7", ""]);
    expect(await amounts({ Region: null })).toEqual(["1200", "50.0", "7", "1"]);
  });

  it("row and where together name the row that is both", async () => {
    expect((await rows({ set: [{ row: 3, where: { Region: "West" }, to: { Amount: 1 } }] }))[2]).toEqual(["1200", "50.0", "1", ""]);
    await expect(rows({ set: [{ row: 2, where: { Region: "West" }, to: { Amount: 1 } }] })).rejects.toThrow('Row 2 of S doesn\'t hold Region "West"');
  });

  it("rows left out for the person's own change to the table aren't told as done", async () => {
    const mine = sales();
    card(mine, "S").init.frameText = JSON.stringify([{ ...table[0], values: ["North", "East", "", ""] }, ...table.slice(1)]);
    const { graph: g, told } = await edit(sales(), { rows: { S: { set: [{ row: 1, to: { Amount: 1 } }] } } }, mine);
    expect(told).toMatch(/^Left out: your change to S, /);
    expect(told).not.toContain("S row 1 now");
    expect(parseFrameSource(card(g!, "S").init.frameText as string)[2].cells).toEqual(["1200", "50.0", "7", ""]);
  });

  it("refuses what would land wrong", async () => {
    for (const [asked, says] of [
      [{ set: [{ where: { Region: "North" }, to: { Amount: 1 } }] }, 'No row of S holds Region "North"'],
      [{ set: [{ where: { Regoin: "West" }, to: { Amount: 1 } }] }, 'no typed column "Regoin"'],
      [{ add: [{ Amt: 1 }] }, 'no column "Amt"'],
      [{ add: [{ Amount: "lots" }] }, '"Amount" holds numbers, and "lots" isn\'t one'],
      [{ add: [{ Day: "soon" }] }, '"Day" holds dates'],
      [{ add: [{ Twice: 4 }] }, '"Twice" is computed'],
      [{ remove: [5] }, "rows 1 to 4, and 5 is none"],
      [{ remove: [0] }, "rows 1 to 4, and 0 is none"],
      [{ remove: [{}] }, "Say what the rows of S hold"],
    ] as const) await expect(edit(sales(), { rows: { S: asked as never } }), says).rejects.toThrow(says);
    await expect(edit(sales(), { rows: { V: { add: [{ A: 1 }] } } })).rejects.toThrow("V holds no table of its own");
  });
});

describe("a question put to a saved graph", () => {
  it("answers the asked cards alone, with a value typed in for it, and gives no graph to save", async () => {
    const Q = 'Q: ArithmeticNode op="add" a<-Total.result lit:b=1';
    expect(await edit(bill(), { ask: true, cards: [Q] })).toEqual({ told: '{\n  "Q": {"result":101}\n}' });
    expect((await edit(bill(), { ask: true, cards: [Q], change: { Qty: { value: "2" } }, out: ["Total", "Q"] })).told).toBe('{\n  "Total": {"result":50},\n  "Q": {"result":51}\n}');
    expect((await edit(bill(), { ask: true, cards: ["Q: ArithmeticNode a<-Totl.result"] })).refused).toContain("Totl");
    const slide = graph('Rate: SliderInputNode value=3 min=0 max=10');
    expect((await edit(slide, { ask: true, cards: ['Q: ArithmeticNode op="mul" a<-Rate.value lit:b=2'], set: { Rate: "7" } })).told).toBe('{\n  "Q": {"result":14}\n}');
  });
});

describe("a graph as a model reads it", () => {
  const long = () => graph(`S: FrameInputNode frameText=${JSON.stringify("Name,N\n" + Array.from({ length: 900 }, (_, i) => `row ${i},${i}`).join("\n"))}\nN: NoteNode body=${JSON.stringify("x".repeat(4000))}`);

  it("every example is under 60,000 characters", () => {
    expect(Object.entries(SEEDS).filter(([, s]) => readableText(s.graph).length >= 60_000).map(([id]) => id)).toEqual([]);
  });

  it("a long table is its size, columns and first rows; named, a card is whole", () => {
    const text = readableText(long());
    expect(text).toMatch(/a table of 900 rows, starting .*row 4.*Columns: Name \(string\), N \(number\)/);
    expect(text).not.toContain("row 5");
    expect(text.length).toBeLessThan(1000);
    const whole = readableText(long(), ["S"]);
    expect(whole).toContain("row 899,899");
    expect(whole).not.toContain(CUT);
    expect(() => readableText(long(), ["Zed"])).toThrow('No card is named "Zed"');
  });

  it("a cut value sent back is refused, as a card or as a setting", async () => {
    const [n, s] = readableText(long()).split("\n");
    for (const cards of [[n], [s]]) {
      expect(cards[0]).toContain(CUT);
      await expect(edit(long(), { cards })).rejects.toThrow("which would lose the rest of it");
    }
    await expect(edit(long(), { change: { N: { body: `${CUT}4000 characters, starting xxx\u27e7` } } })).rejects.toThrow("which would lose the rest of it");
  });
});
