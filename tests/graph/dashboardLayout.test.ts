// [[C100]] chartIsAValue: a Dashboard's rows, columns and stacks.
import { describe, it, expect } from "vitest";
import {
  appendBox, boardNames, linkBox, linkedWith, locate, moveBox, readBoard, removeBox, renameBox, setBoxHeight, setColWidths, MIN_BOX_H,
  type BoardLayout,
} from "../../src/graph/dashboardLayout";

// Two rows: [A | B] and [C | (D over E)].
const base = (): BoardLayout => [
  { cols: [{ w: 1, boxes: [{ name: "A" }] }, { w: 1, boxes: [{ name: "B" }] }] },
  { cols: [{ w: 2, boxes: [{ name: "C" }] }, { w: 1, boxes: [{ name: "D" }, { name: "E" }] }] },
];
const shape = (b: BoardLayout) => b.map((r) => r.cols.map((c) => c.boxes.map((x) => x.name).join("/")).join(" | "));

describe("a board's layout", () => {
  it("reads row by row, column by column, down each stack", () => {
    expect(boardNames(base())).toEqual(["A", "B", "C", "D", "E"]);
    expect(locate(base(), "E")).toEqual({ row: 1, col: 1, at: 1 });
  });

  it("a save that isn't a layout reads as empty, and a nameless box, an empty column or row, a bad width or height go", () => {
    expect(readBoard("A | B")).toEqual([]);
    expect(readBoard([{ cols: [{ w: -1, boxes: [{ name: "A", h: 10 }, { name: "" }] }, { w: 1, boxes: [] }] }, { cols: [] }]))
      .toEqual([{ cols: [{ w: 1, boxes: [{ name: "A" }] }] }]);
  });

  it("a new box takes a row of its own at the end; a removed box leaves no empty column or row", () => {
    expect(shape(appendBox(base(), "F"))).toEqual(["A | B", "C | D/E", "F"]);
    expect(shape(removeBox(removeBox(base(), "D"), "E"))).toEqual(["A | B", "C"]);
    expect(shape(removeBox(base(), "A"))).toEqual(["B", "C | D/E"]);
  });

  it("a rename keeps the box where it is", () => {
    expect(shape(renameBox(base(), "D", "Dee"))).toEqual(["A | B", "C | Dee/E"]);
  });

  it("a box moves into a new row, beside another, or into a stack; indexes read the layout before the move", () => {
    expect(shape(moveBox(base(), "E", { kind: "row", at: 0 }))).toEqual(["E", "A | B", "C | D"]);
    expect(shape(moveBox(base(), "A", { kind: "row", at: 2 }))).toEqual(["B", "C | D/E", "A"]);
    expect(shape(moveBox(base(), "E", { kind: "col", row: 0, at: 1 }))).toEqual(["A | E | B", "C | D"]);
    expect(shape(moveBox(base(), "B", { kind: "stack", row: 1, col: 1, at: 0 }))).toEqual(["A", "C | B/D/E"]);
    expect(shape(moveBox(base(), "D", { kind: "stack", row: 1, col: 1, at: 2 }))).toEqual(["A | B", "C | E/D"]);
  });

  it("a column joining another row takes that row's average width; moved within its own row it keeps its own", () => {
    const b = moveBox(base(), "A", { kind: "col", row: 1, at: 2 });
    expect(b[0].cols.map((c) => c.w)).toEqual([1]);
    expect(b[1].cols.map((c) => c.w)).toEqual([2, 1, 1.5]);
    expect(moveBox(base(), "D", { kind: "col", row: 1, at: 0 })[1].cols.map((c) => c.w)).toEqual([1.5, 2, 1]);
    expect(moveBox(base(), "C", { kind: "col", row: 1, at: 2 })[1].cols.map((c) => c.w)).toEqual([1, 2]);
  });

  it("a set height has a floor and can be cleared; widths set by weight", () => {
    expect(setBoxHeight(base(), "C", 20)[1].cols[0].boxes[0].h).toBe(MIN_BOX_H);
    expect(setBoxHeight(setBoxHeight(base(), "C", 300), "C", undefined)[1].cols[0].boxes[0]).toEqual({ name: "C" });
    expect(setColWidths(base(), 1, [1, 3])[1].cols.map((c) => c.w)).toEqual([1, 3]);
  });

  it("a linked box takes its target's link and height, and a height set on one sets them all", () => {
    const b = linkBox(base(), "D", "C", 200);
    expect(linkedWith(b, "C")).toEqual(["C", "D"]);
    expect([b[1].cols[0].boxes[0].h, b[1].cols[1].boxes[0].h]).toEqual([200, 200]);
    const c = setBoxHeight(b, "C", 260);
    expect([c[1].cols[0].boxes[0].h, c[1].cols[1].boxes[0].h]).toEqual([260, 260]);
    expect(linkedWith(c, "E")).toEqual(["E"]);
  });

  it("a box links only within its row, and leaves its old link for a new one", () => {
    expect(linkedWith(linkBox(base(), "A", "C", 200), "A")).toEqual(["A"]);
    const b = linkBox(linkBox(base(), "D", "C", 200), "D", "E", 120);
    expect(linkedWith(b, "C")).toEqual(["C"]);
    expect(linkedWith(b, "D")).toEqual(["D", "E"]);
  });

  it("clearing a height unlinks, and a link left with one box, or moved away, goes", () => {
    const b = linkBox(base(), "D", "C", 200);
    const cleared = setBoxHeight(b, "D", undefined);
    expect(cleared[1].cols[1].boxes[0]).toEqual({ name: "D" });
    expect(cleared[1].cols[0].boxes[0]).toEqual({ name: "C", h: 200 });
    expect(removeBox(b, "D")[1].cols[0].boxes[0]).toEqual({ name: "C", h: 200 });
    expect(linkedWith(moveBox(b, "D", { kind: "row", at: 0 }), "C")).toEqual(["C"]);
  });

  it("a save's links hold only between boxes of one row, sharing the first one's height", () => {
    const read = readBoard([
      { cols: [{ w: 1, boxes: [{ name: "A", h: 200, link: 1 }] }, { w: 1, boxes: [{ name: "B", h: 300, link: 1 }] }] },
      { cols: [{ w: 1, boxes: [{ name: "C", h: 200, link: 2 }, { name: "D", link: 1.5 }] }] },
    ]);
    expect(read[0].cols.map((c) => c.boxes[0])).toEqual([{ name: "A", h: 200, link: 1 }, { name: "B", h: 200, link: 1 }]);
    expect(read[1].cols[0].boxes).toEqual([{ name: "C", h: 200 }, { name: "D" }]);
  });

  it("no operation changes the layout it was given", () => {
    const b = base();
    const before = JSON.stringify(b);
    moveBox(b, "A", { kind: "row", at: 9 });
    removeBox(b, "C");
    renameBox(b, "B", "X");
    setBoxHeight(b, "A", 200);
    setColWidths(b, 0, [3, 1]);
    linkBox(b, "A", "B", 300);
    expect(JSON.stringify(b)).toBe(before);
  });
});
