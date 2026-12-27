// [[C100]] chartIsAValue, [[controls#Numbers]]
import { describe, expect, it } from "vitest";
import { snapNumber, stepNumber, dialAngle, dialShare } from "../../src/graph/components/numberControl";

describe("a number's slider and dial", () => {
  it("lands on whole steps with none of the arithmetic's own digits, and on both ends", () => {
    expect(snapNumber(0.30000000000000004, 0, 1, 0.1)).toBe(0.3);
    expect(snapNumber(1237, 1000, 2000, 25)).toBe(1225);
    expect(snapNumber(99.9, 0, 100, 30)).toBe(90);
    expect(snapNumber(100, 0, 100, 30)).toBe(100);
    expect(snapNumber(-5, 0, 100, 30)).toBe(0);
    expect(snapNumber(3.2e-7, 0, 1e-6, 1e-8)).toBe(3.2e-7);
  });
  it("moves by the keys a slider takes, and leaves the rest", () => {
    expect(stepNumber("ArrowRight", 5, 0, 100, 1, false)).toBe(6);
    expect(stepNumber("ArrowDown", 5, 0, 100, 1, true)).toBe(0);
    expect(stepNumber("End", 5, 0, 100, 1, false)).toBe(100);
    expect(stepNumber("a", 5, 0, 100, 1, false)).toBeNull();
  });
  it("reads a dial from the lower left clockwise, and never jumps the gap at its foot", () => {
    expect(dialAngle(0, -20, null)).toBeCloseTo(0.5);
    expect(dialAngle(20, 0, null)).toBeCloseTo(0.5 + 90 / 270);
    expect(dialAngle(-1, 20, 0.95)).toBe(1);
    expect(dialAngle(1, 20, 0.05)).toBe(0);
    expect(dialAngle(1, 1, null)).toBeNull();
    expect(dialShare(5, 0, 0)).toBe(0);
  });
});
