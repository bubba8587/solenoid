// [[A1]] visualGraphCalculator, [[auto-arrange-tidy#The three Tidy knobs]], [[auto-arrange-tidy#Building the ELK graph]], [[auto-arrange-tidy#Cable lanes]]
import { afterEach, describe, it, expect } from "vitest";
import ELK from "elkjs";
import { ELK_ROOT_OPTIONS, elkTidyLayout, tidyLayoutOptions, tidyLayerSplitFor, type TidyDirection, type TidyDensity, type TidyWidthCap } from "../../src/graph/tidyArrange";
import { settingsStore } from "../../src/graph/settingsStore";

// Drives elkjs directly with the app's own ELK_ROOT_OPTIONS and tidyLayoutOptions.

const elk = new ELK();

function appOpts(s: { direction: TidyDirection; density: TidyDensity; widthCap: TidyWidthCap }): Record<string, string> {
  return { ...ELK_ROOT_OPTIONS, ...tidyLayoutOptions(s) };
}
const DEFAULT_TIDY = { direction: "right", density: "normal", widthCap: 0 } as const;

type Rect = { id: string; x: number; y: number; w: number; h: number };
const overlaps = (a: Rect, b: Rect) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-6 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1e-6;
function firstOverlap(rects: Rect[]): string | null {
  for (let i = 0; i < rects.length; i++)
    for (let j = i + 1; j < rects.length; j++)
      if (overlaps(rects[i], rects[j])) return `${rects[i].id} ∩ ${rects[j].id}`;
  return null;
}

type ElkNode = { id: string; width: number; height: number };
type ElkEdge = { id: string; sources: string[]; targets: string[] };
async function layout(
  children: ElkNode[],
  edges: ElkEdge[],
  tidy: { direction: TidyDirection; density: TidyDensity; widthCap: TidyWidthCap } = DEFAULT_TIDY,
): Promise<{ rects: Rect[]; width: number; height: number }> {
  // Faithful reproduction: the app stamps the per-node `layerSplit` (the port preset's
  // `options` hook) from the layout's node count — `tidyLayoutOptions` only carries the
  // global strategy switch. Mirror that here via the shared formula.
  const split = tidyLayerSplitFor(children.length, tidy.widthCap);
  const kids = children.map((c) => ({
    ...c,
    ...(split > 0 ? { layoutOptions: { "elk.layered.layerUnzipping.layerSplit": String(split) } } : {}),
  }));
  const g = await elk.layout({ id: "root", layoutOptions: appOpts(tidy), children: kids, edges }) as {
    children?: { id: string; x?: number; y?: number; width?: number; height?: number }[];
    width?: number; height?: number;
  };
  return {
    rects: (g.children ?? []).map((c) => ({ id: c.id, x: c.x ?? 0, y: c.y ?? 0, w: c.width ?? 0, h: c.height ?? 0 })),
    width: g.width ?? 0,
    height: g.height ?? 0,
  };
}

// distinct coordinate buckets among a set of rects (1px tolerance), per axis.
function distinct(rects: Rect[], axis: "x" | "y"): number {
  const vals = rects.map((r) => r[axis]).sort((a, b) => a - b);
  let n = 0;
  let last = Number.NaN;
  for (const v of vals) { if (Number.isNaN(last) || Math.abs(v - last) > 1) { n++; last = v; } }
  return n;
}

describe("tidyLayoutOptions — the three knobs map to ELK options", () => {
  it("tidyLayerSplitFor: 'at most N per row' → ceil(count/cap), floored at 1; 0 uncapped", () => {
    expect(tidyLayerSplitFor(10, 0)).toBe(0);
    // 10 nodes: cap 2 → 5 sublayers, cap 3 → 4, cap 4 → 3 (the per-layer width never exceeds cap).
    expect(tidyLayerSplitFor(10, 2)).toBe(5);
    expect(tidyLayerSplitFor(10, 3)).toBe(4);
    expect(tidyLayerSplitFor(10, 4)).toBe(3);
    expect(tidyLayerSplitFor(1, 4)).toBe(1); // floored at 1
  });
});

describe("width cap wraps a fat layer (layerUnzipping), no overlaps", () => {
  // A 9→1 fan: without a cap ELK stacks all 9 sources in ONE layer (a very tall/wide column);
  // a cap wraps that layer into sublayers so no row holds more than `cap`. RIGHT wraps along
  // x, DOWN along y. The fan is 10 nodes total (9 sources + sink), so the shared split formula
  // gives ceil(10/cap) sublayers: cap 2→5, cap 3→4, cap 4→3 — each keeps the per-row count ≤ cap.
  const fan = () => {
    const children: ElkNode[] = [{ id: "sink", width: 180, height: 80 }];
    const edges: ElkEdge[] = [];
    for (let i = 0; i < 9; i++) {
      children.push({ id: `s${i}`, width: 180, height: 80 });
      edges.push({ id: `e${i}`, sources: [`s${i}`], targets: ["sink"] });
    }
    return { children, edges };
  };
  const sources = (rects: Rect[]) => rects.filter((r) => r.id !== "sink");
  // Largest count of sources sharing one axis bucket (~2px tolerance) — the widest "row".
  const maxPerBucket = (rects: Rect[], axis: "x" | "y"): number => {
    const counts = new Map<number, number>();
    for (const r of rects) {
      const key = Math.round(r[axis] / 2);
      let placed = false;
      for (const k of counts.keys()) if (Math.abs(k - key) <= 1) { counts.set(k, counts.get(k)! + 1); placed = true; break; }
      if (!placed) counts.set(key, 1);
    }
    return Math.max(...counts.values());
  };

  it("RIGHT: each cap wraps the 9-fan so no x-column exceeds the cap; shorter than uncapped", async () => {
    const { children, edges } = fan();
    const uncapped = await layout(children, edges, { direction: "right", density: "normal", widthCap: 0 });
    expect(distinct(sources(uncapped.rects), "x")).toBe(1);      // all 9 in one column
    expect(maxPerBucket(sources(uncapped.rects), "x")).toBe(9);
    expect(firstOverlap(uncapped.rects)).toBeNull();
    for (const cap of [2, 3, 4] as const) {
      const capped = await layout(children, edges, { direction: "right", density: "normal", widthCap: cap });
      expect(distinct(sources(capped.rects), "x")).toBeGreaterThan(1);       // it wrapped
      expect(maxPerBucket(sources(capped.rects), "x")).toBeLessThanOrEqual(cap); // no row over cap
      expect(capped.height).toBeLessThan(uncapped.height);                    // the fat column shrank
      expect(firstOverlap(capped.rects)).toBeNull();
    }
  });

  it("DOWN: each cap wraps the 9-fan so no y-row exceeds the cap; shorter than uncapped", async () => {
    const { children, edges } = fan();
    const uncapped = await layout(children, edges, { direction: "down", density: "normal", widthCap: 0 });
    expect(distinct(sources(uncapped.rects), "y")).toBe(1);
    expect(maxPerBucket(sources(uncapped.rects), "y")).toBe(9);
    expect(firstOverlap(uncapped.rects)).toBeNull();
    for (const cap of [2, 3, 4] as const) {
      const capped = await layout(children, edges, { direction: "down", density: "normal", widthCap: cap });
      expect(distinct(sources(capped.rects), "y")).toBeGreaterThan(1);
      expect(maxPerBucket(sources(capped.rects), "y")).toBeLessThanOrEqual(cap);
      expect(capped.width).toBeLessThan(uncapped.width);
      expect(firstOverlap(capped.rects)).toBeNull();
    }
  });
});

describe("Tidy makes no room for cable lanes", () => {
  afterEach(() => settingsStore.set("tidyDirection", "right"));

  /** The app's own `elkTidyLayout` over plain cards (`[width, height]` by name) and cables written "card.socket". */
  async function tidy(
    cards: Record<string, readonly [number, number]>,
    cables: ReadonlyArray<readonly [from: string, to: string]>,
    direction: TidyDirection = "right",
    density: TidyDensity = "normal",
  ): Promise<Record<string, Rect>> {
    settingsStore.set("tidyDirection", direction);
    const nodes = Object.entries(cards).map(([id, [width, height]]) => {
      const sockets = (ends: string[]) => Object.fromEntries(
        [...new Set(ends.filter((e) => e.startsWith(`${id}.`)).map((e) => e.slice(id.length + 1)))].map((k, index) => [k, { index }]));
      return { id, width, height, inputs: sockets(cables.map((c) => c[1])), outputs: sockets(cables.map((c) => c[0])) };
    });
    const connections = cables.map(([from, to], i) => {
      const [source, sourceOutput] = from.split("."), [target, targetInput] = to.split(".");
      return { id: `e${i}`, source, sourceOutput, target, targetInput };
    });
    const at: Record<string, Rect> = {};
    await elkTidyLayout(elk as unknown as Parameters<typeof elkTidyLayout>[0], {
      nodes: nodes as unknown as Parameters<typeof elkTidyLayout>[1]["nodes"],
      connections,
      options: tidyLayoutOptions({ direction, density, widthCap: 0 }),
      translate: (id, x, y) => { at[id] = { id, x, y, w: cards[id][0], h: cards[id][1] }; },
    });
    expect(Object.keys(at)).toHaveLength(nodes.length);
    expect(firstOverlap(Object.values(at))).toBeNull();
    return at;
  }

  // HTML Showcase's Invoice group: "Awaiting payment" reads This customer's orders and feeds the page's first input.
  it("a card feeding a far column's first input stays near its source, not at the top of the group", async () => {
    const at = await tidy(
      {
        orders: [244, 303], customer: [184, 137], number: [184, 137], issued: [184, 137], mine: [139, 59],
        awaiting: [244, 201], products: [244, 305], lines: [127, 59], total: [244, 201], rawTax: [117, 42],
        tax: [101, 59], due: [75, 59], page: [244, 380],
      },
      [
        ["awaiting.summary", "page.unpaid"], ["number.value", "page.number"], ["issued.value", "page.issued"],
        ["customer.value", "page.customer"], ["lines.frame", "page.lines"], ["total.summary", "page.subtotal"],
        ["tax.result", "page.tax"], ["due.result", "page.due"],
        ["orders.frame", "mine.frame"], ["customer.value", "mine.value0"], ["mine.frame", "awaiting.frame"],
        ["mine.frame", "lines.left"], ["products.frame", "lines.right"], ["mine.frame", "total.frame"],
        ["total.summary", "rawTax.a"], ["rawTax.result", "tax.value"], ["total.summary", "due.a"], ["tax.result", "due.b"],
      ],
    );
    const middle = (r: Rect) => r.y + r.h / 2;
    const apart = Math.abs(middle(at.awaiting) - middle(at.mine));
    expect(apart, "farther from its source than one card and a gap").toBeLessThan(at.awaiting.h + 38);
  });

  // Tall cards on either side of the lanes, so their column alone sets the gap.
  const TALL = 300;
  async function gapAroundLanes(lanes: number, direction: TidyDirection, density: TidyDensity): Promise<number> {
    const down = direction === "down";
    const tall = down ? [TALL, 180] as const : [180, TALL] as const;
    const at = await tidy(
      { first: tall, second: tall, src: [180, 100], sink: [180, 100] },
      [
        ["src.a", "first.in"], ["first.out", "sink.first"],
        ...Array.from({ length: lanes }, (_, i) => ["src.b", `sink.lane${i}`] as const),
        ["src.c", "second.in"], ["second.out", "sink.last"],
      ],
      direction, density,
    );
    return (down ? Math.abs(at.first.x - at.second.x) : Math.abs(at.first.y - at.second.y)) - TALL;
  }

  for (const direction of ["right", "down"] as const) {
    it(`${direction.toUpperCase()}: two cards with a cable's lane between them stand at the density's card gap`, async () => {
      for (const [density, gap] of [["compact", 24], ["normal", 38], ["airy", 56]] as const) {
        const got = await gapAroundLanes(1, direction, density);
        expect(got, density).toBeGreaterThanOrEqual(gap);
        expect(got, density).toBeLessThanOrEqual(gap + 1); // ELK draws a cable 1px thick
      }
    });

    // ELK still adds 3px a lane at an edge gap of 0; its own default edge gap adds 11.
    it(`${direction.toUpperCase()}: more cables from the same output widen that gap by no more than 3px each`, async () => {
      const one = await gapAroundLanes(1, direction, "normal");
      expect(await gapAroundLanes(4, direction, "normal")).toBeLessThanOrEqual(one + 3 * 3);
    });
  }
});
