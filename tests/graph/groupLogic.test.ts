// [[A1]] visualGraphCalculator, [[group-expand-push#Who is a member]], [[group-expand-push#LayoutFx]], [[group-expand-push#Groups are React Flow sub-flows]],
// [[group-expand-push#Who is a member]]
import type { View } from "../../src/graph/view";
import { describe, it, expect } from "vitest";
import { moveGroupMembers, reconcileGroupMembership, absorbIntoContainingGroup, withLockedGroupsPinned } from "../../src/graph/groupLogic";
import { GroupNode } from "../../src/graph/nodeClasses";
import type { GraphEditor } from "../../src/graph/graphEditor";
import type { Schemes } from "../../src/graph/schemes";

type Editor = GraphEditor<Schemes>;

function harness() {
  const at = new Map([["a", { x: 0, y: 0 }], ["b", { x: 100, y: 0 }], ["c", { x: 200, y: 0 }]]);
  const view = {
    position: (id: string) => at.get(id),
    moveNode: (id: string, pos: { x: number; y: number }) => { at.set(id, pos); return Promise.resolve(true); },
  } as unknown as View;
  return { view, group: { members: ["a", "b", "c"] } as unknown as GroupNode, at };
}

describe("moveGroupMembers: a card moves once, by its group or by the drag", () => {
  it("moves every member for a push, and for a drag that lists the group alone", () => {
    // React Flow drags a pasted group, its members selected with it, as the group alone.
    for (const moving of [undefined, new Set(["g"])]) {
      const h = harness();
      moveGroupMembers(h.view, h.group, 10, 5, moving);
      expect([...h.at.values()]).toEqual([{ x: 10, y: 5 }, { x: 110, y: 5 }, { x: 210, y: 5 }]);
    }
  });

  it("leaves a member the drag lists itself", () => {
    const h = harness();
    moveGroupMembers(h.view, h.group, 10, 5, new Set(["g", "b"]));
    expect([...h.at.values()]).toEqual([{ x: 10, y: 5 }, { x: 100, y: 0 }, { x: 210, y: 5 }]);
  });
});

describe("collapsed groups never absorb members", () => {
  // Geometry: collapsed A renders 160×40 at (0,0); expanded B is 400×300 at (600,0).
  // The loose node is 180×80.
  function harness2() {
    const groupA = new GroupNode({ label: "Group", collapsed: true,  width: 320, height: 220 });
    const groupB = new GroupNode({ label: "Group", collapsed: false, width: 400, height: 300 });
    const loose = { id: "n1" };
    const ids = new Map<string, unknown>([[groupA.id, groupA], [groupB.id, groupB], ["n1", loose]]);
    const nodeViews = new Map<string, { position: { x: number; y: number }; element: { offsetWidth: number; offsetHeight: number } }>([
      [groupA.id, { position: { x: 0, y: 0 },   element: { offsetWidth: 160, offsetHeight: 40 } }],
      [groupB.id, { position: { x: 600, y: 0 }, element: { offsetWidth: 400, offsetHeight: 300 } }],
      ["n1",      { position: { x: 0, y: 0 },   element: { offsetWidth: 180, offsetHeight: 80 } }],
    ]);
    const editor = {
      getNode: (id: string) => ids.get(id),
      getNodes: () => [...ids.values()],
    } as unknown as Editor;
    const view = {
      position: (id: string) => nodeViews.get(id)?.position,
      hasNode: (id: string) => nodeViews.has(id),
      nodeElement: (id: string) => (nodeViews.get(id)?.element ?? null) as unknown as HTMLElement | null,
    } as unknown as View;
    const setLoosePos = (x: number, y: number) => { nodeViews.get("n1")!.position = { x, y }; };
    return { groupA, groupB, editor, view, setLoosePos, nodeViews };
  }

  it("drag-drop onto a collapsed group's card does not join it", () => {
    const h = harness2();
    h.setLoosePos(-10, -10); // node center (80, 30) — inside A's 160×40 card
    reconcileGroupMembership(h.editor, h.view, "n1");
    expect(h.groupA.members).toEqual([]);
  });

  it("drag-drop into an expanded group still joins (guard doesn't overblock)", () => {
    const h = harness2();
    h.setLoosePos(650, 50); // center (740, 90) — inside B's 400×300 box
    reconcileGroupMembership(h.editor, h.view, "n1");
    expect(h.groupB.members).toEqual(["n1"]);
  });

  it("a new node fully over a collapsed card is not absorbed; over an expanded box it is", () => {
    const h = harness2();
    // A tiny node fully inside A's card bounds.
    h.nodeViews.get("n1")!.element = { offsetWidth: 40, offsetHeight: 20 };
    h.setLoosePos(10, 10);
    expect(absorbIntoContainingGroup(h.editor, h.view, "n1")).toBe(false);
    expect(h.groupA.members).toEqual([]);
    // Same node fully inside B's expanded box → absorbed.
    h.setLoosePos(650, 50);
    expect(absorbIntoContainingGroup(h.editor, h.view, "n1")).toBe(true);
    expect(h.groupB.members).toEqual(["n1"]);
  });
});

describe("withLockedGroupsPinned", () => {
  it("pins every locked group and preserves the caller's set", () => {
    const locked = new GroupNode();
    (locked as unknown as { id: string }).id = "gLocked";
    locked.lockedPosition = true;
    locked.members = ["m1"];
    const loose = new GroupNode();
    (loose as unknown as { id: string }).id = "gLoose";
    const plain = { id: "n1" };
    const editor = { getNodes: () => [locked, loose, plain] } as unknown as Editor;

    const pinned = withLockedGroupsPinned(editor, new Set(["seed"]));
    expect(pinned.has("gLocked")).toBe(true);   // locked group is pinned
    expect(pinned.has("gLoose")).toBe(false);   // an unlocked group is not
    expect(pinned.has("seed")).toBe(true);      // caller's pins are kept
    expect(pinned.has("n1")).toBe(false);       // plain nodes untouched
    expect(pinned.has("m1")).toBe(true);        // a locked group's member holds with it
  });
});
