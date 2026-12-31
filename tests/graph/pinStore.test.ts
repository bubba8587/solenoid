// [[A1]] visualGraphCalculator, [[stores#Node-keyed stores in brief]]
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pinStore } from "../../src/graph/pinStore";
import { togglePins } from "../../src/graph/pinActions";
import { ConduitNode, DisplayNode, FormatControllerNode } from "../../src/graph/nodeClasses";

beforeEach(() => {
  pinStore.clear();
});

describe("pinStore — toggle / remove / clear", () => {
  it("toggle pins, toggles off, and notifies on both edges; nodes are independent", () => {
    const cb = vi.fn();
    pinStore.subscribe(cb);
    pinStore.toggle("n1");
    pinStore.toggle("n2");
    expect(pinStore.has("n1")).toBe(true);
    expect(pinStore.list()).toHaveLength(2);
    pinStore.toggle("n1"); // unpin n1 only
    expect(pinStore.has("n1")).toBe(false);
    expect(pinStore.has("n2")).toBe(true);
    expect(cb).toHaveBeenCalledTimes(3);
  });

  it("remove drops only the targeted node's pin, and notifies", () => {
    pinStore.toggle("n1");
    pinStore.toggle("n2");
    const cb = vi.fn();
    pinStore.subscribe(cb);
    pinStore.remove("n1");
    expect(pinStore.has("n1")).toBe(false);
    expect(pinStore.has("n2")).toBe(true);
    expect(cb).toHaveBeenCalledOnce();
  });

  it("remove no-ops and does not notify when the node is not pinned", () => {
    const cb = vi.fn();
    pinStore.subscribe(cb);
    pinStore.remove("n1");
    expect(cb).not.toHaveBeenCalled();
  });

  it("clear removes all pins and notifies — but not when already empty", () => {
    pinStore.toggle("n1");
    pinStore.toggle("n2");
    const cb = vi.fn();
    pinStore.subscribe(cb);
    pinStore.clear();
    expect(pinStore.list()).toHaveLength(0);
    expect(cb).toHaveBeenCalledOnce();
    pinStore.clear(); // already empty — no second notify
    expect(cb).toHaveBeenCalledOnce();
  });
});

describe("pinStore — several cards at once", () => {
  it("pins and unpins as one change, and notifies only when something changed", () => {
    pinStore.toggle("n1");
    const cb = vi.fn();
    pinStore.subscribe(cb);
    pinStore.set(["n1", "n2", "n3"], true);
    expect(pinStore.serialize()).toEqual([{ nodeId: "n1" }, { nodeId: "n2" }, { nodeId: "n3" }]);
    pinStore.set(["n1", "n2"], true);
    pinStore.set(["n1", "n3", "n9"], false);
    expect(pinStore.serialize()).toEqual([{ nodeId: "n2" }]);
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it("togglePins pins the rest of a part-pinned selection, unpins a pinned one, and skips what is only wiring", () => {
    const cards = [new DisplayNode({}), new DisplayNode({})], wiring = [new ConduitNode({}), new FormatControllerNode({})];
    pinStore.toggle(cards[0].id);
    expect(togglePins([...cards, ...wiring])).toBe(true);
    expect(pinStore.list().map((p) => p.nodeId)).toEqual(cards.map((n) => n.id));
    togglePins([...cards, ...wiring]);
    expect(pinStore.list()).toEqual([]);
    expect(togglePins(wiring)).toBe(false);
  });
});

describe("pinStore — serialize / merge", () => {
  it("round-trips through plain copies: mutating either side never reaches the store", () => {
    const incoming = [{ nodeId: "n1" }, { nodeId: "n2" }];
    pinStore.merge(incoming);
    incoming[0].nodeId = "mutated";
    const s = pinStore.serialize();
    expect(s).toEqual([{ nodeId: "n1" }, { nodeId: "n2" }]);
    s.push({ nodeId: "n99" });
    expect(pinStore.list()).toHaveLength(2);
  });

  it("merge adds to the current pins once each, drops an older save's output, and notifies once", () => {
    pinStore.toggle("n1");
    const cb = vi.fn();
    pinStore.subscribe(cb);
    const saved = JSON.parse('[{ "nodeId": "n2", "outputKey": "value" }, { "nodeId": "n1", "outputKey": "other" }]') as { nodeId: string }[];
    pinStore.merge(saved);
    expect(pinStore.serialize()).toEqual([{ nodeId: "n1" }, { nodeId: "n2" }]);
    expect(cb).toHaveBeenCalledOnce();
  });
});
