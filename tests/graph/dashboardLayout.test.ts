// [[C100]] chartIsAValue: a Dashboard's snapped and loose groups.
import { describe, it, expect } from "vitest";
import {
  appendBox, boardNames, heightOwner, isBox, locate, moveBox, nodeAt, readBoard, removeBox, renameBox, setHeight, setShare, setWeights,
  MIN_BOX_H, type BoardLayout, type BoardNode,
} from "../../src/graph/dashboardLayout";

// [A | B] snapped side by side, then [C | (D over E)]: C beside a snapped stack of D and E.
const base = (): BoardLayout => readBoard({
  dir: "col", items: [
    { dir: "row", snap: true, items: [{ box: "A" }, { box: "B" }] },
    { dir: "row", snap: true, items: [{ box: "C", w: 2 }, { dir: "col", snap: true, items: [{ box: "D" }, { box: "E" }] }] },
  ],
});
/** A compact picture: `[a b]` a snapped row, `(a b)` a loose one, `{a b}` a snapped column, `<a b>` a loose one. */
const shape = (n: BoardNode): string => {
  if (isBox(n)) return n.box;
  const [o, c] = n.dir === "row" ? (n.snap ? "[]" : "()") : (n.snap ? "{}" : "<>");
  return o + n.items.map(shape).join(" ") + c;
};

describe("a board's layout", () => {
  it("reads in reading order and finds a box by its path", () => {
    expect(boardNames(base())).toEqual(["A", "B", "C", "D", "E"]);
    expect(locate(base(), "E")).toEqual([1, 1, 1]);
    expect(shape(base())).toBe("<[A B] [C {D E}]>");
  });

  it("a save that isn't a layout is an empty board; a group of one is its item; a group in its own kind joins it", () => {
    expect(readBoard("A | B")).toEqual({ dir: "col", items: [] });
    expect(shape(readBoard({ dir: "col", items: [{ dir: "row", snap: true, items: [{ box: "A" }] }, { box: "" }] }))).toBe("<A>");
    const nested = readBoard({ dir: "col", items: [{ dir: "row", snap: true, w: 1, items: [{ box: "A", w: 1 }, { dir: "row", snap: true, w: 2, items: [{ box: "B" }, { box: "C" }] }] }, { box: "Z" }] });
    expect(shape(nested)).toBe("<[A B C] Z>");
    expect((nodeAt(nested, [0]) as { items: BoardNode[] }).items.map((x) => x.w)).toEqual([1, 1, 1]);
  });

  it("a new box sits loose at the board's end; a removed box leaves no empty or one-item group", () => {
    expect(shape(appendBox(base(), "F"))).toBe("<[A B] [C {D E}] F>");
    expect(shape(removeBox(removeBox(base(), "D"), "E"))).toBe("<[A B] C>");
    expect(shape(removeBox(base(), "A"))).toBe("<B [C {D E}]>");
    expect(shape(renameBox(base(), "D", "Dee"))).toBe("<[A B] [C {Dee E}]>");
  });

  it("a box dropped beside another snaps into a row with it, taking half its width", () => {
    const b = moveBox(base(), "E", { kind: "beside", target: "A", side: "after" });
    expect(shape(b)).toBe("<[A E B] [C D]>");
    expect((nodeAt(b, [0]) as { items: BoardNode[] }).items.map((x) => x.w)).toEqual([0.5, 0.5, undefined]);
    expect(shape(moveBox(base(), "A", { kind: "beside", target: "D", side: "before" }))).toBe("<B [C {[A D] E}]>");
  });

  it("a box dropped above or below another snaps into a column with it", () => {
    expect(shape(moveBox(base(), "A", { kind: "stack", target: "B", side: "before" }))).toBe("<{A B} [C {D E}]>");
    expect(shape(moveBox(base(), "B", { kind: "stack", target: "E", side: "after" }))).toBe("<A [C {D E B}]>");
    expect(shape(moveBox(base(), "E", { kind: "stack", target: "C", side: "after" }))).toBe("<[A B] [{C E} D]>");
  });

  it("a box dropped on the board sits loose there", () => {
    expect(shape(moveBox(base(), "E", { kind: "board", at: 0 }))).toBe("<E [A B] [C D]>");
    expect(shape(moveBox(base(), "A", { kind: "board", at: 2 }))).toBe("<B [C {D E}] A>");
  });

  it("a box loosened where it is leaves its group, the boxes on either side staying snapped", () => {
    const three = readBoard({ dir: "col", items: [{ dir: "row", snap: true, h: 200, items: [{ box: "A" }, { box: "B" }, { box: "C" }] }] });
    const b = moveBox(three, "B", { kind: "unsnap" });
    expect(shape(b)).toBe("<(A B C)>");
    expect((nodeAt(b, [0]) as { items: BoardNode[] }).items.map((x) => x.h)).toEqual([200, undefined, 200]);
    const four = readBoard({ dir: "col", items: [{ dir: "row", snap: true, items: [{ box: "A" }, { box: "B" }, { box: "C" }, { box: "D" }] }] });
    expect(shape(moveBox(four, "B", { kind: "unsnap" }))).toBe("<(A B [C D])>");
    // Snapping it to the next box again: the loose row keeps A and B loose, B snapped to C.
    expect(shape(moveBox(moveBox(three, "B", { kind: "unsnap" }), "B", { kind: "beside", target: "C", side: "before" }))).toBe("<(A [B C])>");
    // A box loosened from a stack lets go of the width it shared.
    expect(shape(moveBox(base(), "E", { kind: "unsnap" }))).toBe("<[A B] [C <D E>]>");
    expect(shape(moveBox(base(), "C", { kind: "unsnap" }))).toBe("<[A B] (C {D E})>");
  });

  it("a bottom edge belongs to whatever ends on it", () => {
    const b = base();
    // Boxes snapped side by side end on their row's bottom.
    expect(heightOwner(b, locate(b, "A")!)).toEqual([0]);
    // A stack's last box, stretched by its row, ends on the row's bottom too; a box above it ends on its own.
    expect(heightOwner(b, locate(b, "E")!)).toEqual([1]);
    expect(heightOwner(b, locate(b, "D")!)).toEqual([1, 1, 0]);
    // A loose item ends on its own bottom.
    const loose = moveBox(b, "B", { kind: "unsnap" });
    expect(heightOwner(loose, locate(loose, "B")!)).toEqual([0, 1]);
    // A box alone on the board ends on its own.
    expect(heightOwner(appendBox(b, "F"), [2])).toEqual([2]);
  });

  it("a height has a floor and clears; widths set by weight and by share", () => {
    expect(setHeight(base(), [1], 20).items[1].h).toBe(MIN_BOX_H);
    expect(setHeight(setHeight(base(), [1], 300), [1], undefined).items[1].h).toBeUndefined();
    expect((setWeights(base(), [1], [1, 3]).items[1] as { items: BoardNode[] }).items.map((x) => x.w)).toEqual([1, 3]);
    expect(setShare(base(), [0], 0.5).items[0].w).toBe(0.5);
    expect(setShare(setShare(base(), [0], 0.5), [0], 0.99).items[0].w).toBeUndefined();
    // A snapped column's items share its width: none of their own.
    expect(nodeAt(setShare(base(), [1, 1, 0], 0.5), [1, 1, 0])!.w).toBeUndefined();
  });

  it("no operation changes the layout it was given", () => {
    const b = base();
    const before = JSON.stringify(b);
    moveBox(b, "A", { kind: "board", at: 9 });
    moveBox(b, "B", { kind: "unsnap" });
    moveBox(b, "E", { kind: "beside", target: "A", side: "before" });
    removeBox(b, "C");
    renameBox(b, "B", "X");
    setHeight(b, [0], 200);
    setWeights(b, [0], [3, 1]);
    setShare(b, [0], 0.5);
    expect(JSON.stringify(b)).toBe(before);
  });
});
