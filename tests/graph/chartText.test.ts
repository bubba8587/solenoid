// [[C100]] chartIsAValue, [[chart-figures#How wide text is]]
import { afterEach, describe, expect, it, vi } from "vitest";
import { mulberry32 } from "../../src/graph/monteCarlo";
import { cutText, textWidth, widestText } from "../../src/graph/components/textWidth";

const rnd = mulberry32(20261230);
const LETTERS = "iljtfr.' aenosuc0123456789ABCDEGHKNOPQRSTUVXYZmwMW";
/** A proportional face: the narrow letters first in `LETTERS`, the wide ones last. */
const em = (text: string) => [...text].reduce((w, c) => w + 0.22 + 0.7 * (Math.max(0, LETTERS.indexOf(c)) / LETTERS.length), 0);
const name = (n: number) => Array.from({ length: n }, () => LETTERS[Math.floor(rnd() * LETTERS.length)]).join("");

describe("text cut to its room", () => {
  it("never passes it, keeps as much as fits, and at least a letter", () => {
    let whole = 0, cut = 0, letter = 0;
    for (let k = 0; k < 3000; k++) {
      const text = name(1 + Math.floor(rnd() * 30)).trim() || "x", max = rnd() * 20, got = cutText(text, max, em);
      const why = `"${text}" in ${max}: "${got}"`;
      if (em(text) <= max) { whole++; expect(got, why).toBe(text); continue; }
      expect(got.endsWith("\u2026"), why).toBe(true);
      const kept = got.slice(0, -1);
      expect(kept.length >= 1 && text.startsWith(kept), why).toBe(true);
      if (em(got) > max) { letter++; expect(kept, why).toBe(text[0]); } else cut++;
      // One letter more, spaces before the ellipsis dropped, doesn't fit.
      const more = [...text].slice(0, text.slice(kept.length).search(/\S/) + kept.length + 1).join("");
      if (more.length < text.length) expect(em(`${more}\u2026`), why).toBeGreaterThan(max);
    }
    for (const n of [whole, cut, letter]) expect(n).toBeGreaterThan(50);
    expect(cutText("\u{1F69A}\u{1F69A}\u{1F69A}", 0, (t) => t.length)).toBe("\u{1F69A}\u2026");
  });
});

describe("the widest of many", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it("is the widest measured one by one, not the longest", async () => {
    vi.stubGlobal("document", { documentElement: {}, createElement: () => ({ getContext: () => ({ font: "", measureText: (t: string) => ({ width: em(t) * 100 }) }) }) });
    vi.stubGlobal("Element", class {});
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "Face, sans-serif" }));
    // A copy of its own, since the module keeps the canvas it first found.
    const own = "../../src/graph/components/textWidth.ts?canvas";
    const face = (await import(/* @vite-ignore */ own)) as { widestText: typeof widestText; textWidth: typeof textWidth };
    expect(face.textWidth("iiii", 9)).toBeLessThan(face.textWidth("WWWW", 9) / 2);
    for (let k = 0; k < 200; k++) {
      const names = Array.from({ length: 1 + Math.floor(rnd() * 40) }, () => name(3 + Math.floor(rnd() * 12)));
      expect(face.widestText(names, 9), names.join("|")).toBeCloseTo(Math.max(...names.map((n) => em(n) * 9)), 6);
    }
    expect(face.widestText(["iiiiiiii", "WWWW"], 9)).toBeCloseTo(em("WWWW") * 9, 6);
    expect(face.widestText([], 9)).toBe(0);
  });
});
