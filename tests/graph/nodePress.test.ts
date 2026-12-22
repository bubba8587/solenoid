// [[A1]] visualGraphCalculator
import { describe, it, expect } from "vitest";
import { cardStopsPress } from "../../src/graph/nodePress";

const el = (tagName: string, inButton = false) =>
  ({ tagName, isContentEditable: false, closest: () => (inButton ? {} : null) }) as unknown as Element;

describe("[[A1]] visualGraphCalculator: a card's controls and the node drag", () => {
  it("lets a button hear its own pointerdown, and stops the mousedown that would drag the card", () => {
    expect(cardStopsPress("pointerdown", el("BUTTON", true))).toBe(false);
    expect(cardStopsPress("mousedown", el("BUTTON", true))).toBe(true);
  });
  it("stops both on a field, and neither on the card's own body", () => {
    for (const type of ["pointerdown", "mousedown"] as const) {
      expect(cardStopsPress(type, el("INPUT"))).toBe(true);
      expect(cardStopsPress(type, el("DIV"))).toBe(false);
    }
  });
});
