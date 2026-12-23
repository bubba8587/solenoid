// [[B17]], [[C48]]
import { describe, it, expect } from "vitest";
import { columnPickersOf } from "../../src/graph/nodes/columnPickerHook";
import { SortFrameNode, GetColumnNode, JoinNode } from "../../src/graph/nodes/frame";

// B4: the three customer nodes declare which literal names a column of which frame input.

describe("the three customer nodes declare their column pickers", () => {
  it("Sort: column ← frame", () => {
    expect(columnPickersOf(new SortFrameNode())).toEqual([{ key: "column", frameInput: "frame" }]);
  });
  it("Get Column: name ← frame", () => {
    expect(columnPickersOf(new GetColumnNode())).toEqual([{ key: "name", frameInput: "frame" }]);
  });
  it("Join: leftKey ← left, rightKey ← right", () => {
    expect(columnPickersOf(new JoinNode())).toEqual([
      { key: "leftKey", frameInput: "left" },
      { key: "rightKey", frameInput: "right" },
    ]);
  });
  it("a node without the hook declares nothing", () => {
    expect(columnPickersOf({})).toEqual([]);
  });
});
