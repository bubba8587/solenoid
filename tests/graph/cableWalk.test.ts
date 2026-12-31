// [[B3]] sameNodeEverywhere, [[canvas-interactions#Walking the cables]], [[pinned-cards#The layout]]
import { afterEach, describe, expect, it } from "vitest";
import { walkStops } from "../../src/graph/cableWalk";
import { dockedNodeStore } from "../../src/graph/dockedNodeStore";
import type { GraphEditor } from "../../src/graph/graphEditor";
import { ArithmeticNode, ConduitNode, DisplayNode, FormatControllerNode, GroupNode, ValueInputNode } from "../../src/graph/nodeClasses";
import { pinLinks } from "../../src/graph/pinLinks";
import type { Schemes, SolenoidNode } from "../../src/graph/schemes";

/** The two reads a walk makes of an editor, over cables written "a.out -> b.in". */
function graph(nodes: Record<string, object>, cables: string[]) {
  Object.entries(nodes).forEach(([id, n], i) => Object.assign(n, { id, position: { x: 0, y: i * 100 } }));
  const conns = cables.map((c, i) => {
    const [source, sourceOutput, target, targetInput] = c.split(/ -> |\./);
    return { id: `k${i}`, source, sourceOutput, target, targetInput };
  });
  return { getNode: (id: string) => nodes[id] as SolenoidNode | undefined, getNodes: () => Object.values(nodes), getConnections: () => conns } as unknown as GraphEditor<Schemes>;
}
const ids = (e: GraphEditor<Schemes>, home: string, side: "input" | "output") => walkStops(e, home, side).map((s) => s.nodeId);
const value = () => new ValueInputNode({}), sum = () => new ArithmeticNode({}), show = () => new DisplayNode({});

afterEach(() => dockedNodeStore.clear());

describe("walkStops", () => {
  it("follows the home card's sockets in order, whichever cable came first", () => {
    const e = graph({ x: value(), y: value(), add: sum() }, ["x.value -> add.b", "y.value -> add.a"]);
    expect(ids(e, "add", "input")).toEqual(["y", "x"]);
    expect(ids(e, "x", "output")).toEqual(["add"]);
    expect(ids(e, "x", "input")).toEqual([]);
  });

  it("a card on two sockets is one stop naming both", () => {
    const e = graph({ x: value(), add: sum() }, ["x.value -> add.a", "x.value -> add.b"]);
    const [stop, ...rest] = walkStops(e, "add", "input");
    expect(rest).toEqual([]);
    expect(stop.via).toHaveLength(2);
    expect(stop.cables).toEqual(["k0", "k1"]);
  });

  it("passes through a Conduit by lane, and a docked Format Controller", () => {
    const e = graph({ x: value(), y: value(), wire: new ConduitNode({}), fc: new FormatControllerNode({}), a: show(), b: show() },
      ["x.value -> wire.in_0", "y.value -> wire.in_1", "wire.out_0 -> fc.in", "fc.out -> a.in", "wire.out_1 -> b.in"]);
    expect(ids(e, "x", "output")).toEqual(["fc"]);
    dockedNodeStore.dock("fc", { hostNodeId: "a", socketKey: "in", side: "input" });
    expect(ids(e, "x", "output")).toEqual(["a"]);
    expect(ids(e, "a", "input")).toEqual(["x"]);
    expect(ids(e, "b", "input")).toEqual(["y"]);
    expect(walkStops(e, "x", "output")[0].cables).toEqual(["k0", "k2", "k3"]);
  });

  it("a group walks only the cables that cross its edge", () => {
    const group = new GroupNode({});
    group.members = ["add", "a"];
    const e = graph({ x: value(), add: sum(), a: show(), b: show(), group }, ["x.value -> add.a", "add.result -> a.in", "a.out -> b.in"]);
    expect(ids(e, "group", "input")).toEqual(["x"]);
    expect(ids(e, "group", "output")).toEqual(["b"]);
  });
});

describe("pinLinks", () => {
  it("joins pinned cards through unpinned ones, stopping at the first pin", () => {
    const e = graph({ x: value(), add: sum(), a: show(), b: show() }, ["x.value -> add.a", "add.result -> a.in", "a.out -> b.in"]);
    expect(pinLinks(e, ["x", "a", "b"])).toEqual([["x", "a"], ["a", "b"]]);
    expect(pinLinks(e, ["x", "b"])).toEqual([["x", "b"]]);
  });
});
