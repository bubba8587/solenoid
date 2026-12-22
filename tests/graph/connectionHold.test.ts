// [[C23]] calcModes, [[live-connections#A cadence holds wired changes]]
import { describe, it, expect, vi, afterEach } from "vitest";
import { FxNode, RoadRoutesNode, WeatherNode } from "../../src/graph/nodes/connection";
import { connectionStore, refreshConnection, refreshAllConnections, scheduleConnectionRecalc, whenConnectionsSettled } from "../../src/graph/connectionStore";

import { CompositeInputNode, CompositeNode, CompositeOutputNode } from "../../src/graph/nodes/composite";
import { isSolError } from "../../src/graph/errorValue";
import { ExpressionNode } from "../../src/graph/nodes/expression";
import { ValueInputNode } from "../../src/graph/nodes/control";
import { GraphEditor } from "../../src/graph/graphEditor";
import { DataflowEngine } from "../../src/graph/dataflowEngine";
import { GraphConnection } from "../../src/graph/graphModel";
import { setEditorRefs } from "../../src/graph/process";
import type { Schemes } from "../../src/graph/schemes";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function rates(ok = () => true) {
  const urls: string[] = [];
  globalThis.fetch = vi.fn(async (url: string | URL) => {
    urls.push(String(url));
    const to = new URL(String(url)).searchParams.get("symbols")!;
    const good = ok();
    return {
      ok: good, status: good ? 200 : 500, statusText: good ? "OK" : "Down", headers: { get: () => "application/json" },
      text: async () => JSON.stringify({ base: "USD", date: "2026-09-01", rates: { [to]: to === "EUR" ? 0.9 : 0.75 } }),
    } as unknown as Response;
  }) as unknown as typeof fetch;
  return urls;
}
/** Past every load, its recompute, and the window in which a chain may still land. */
const settle = async () => { await whenConnectionsSettled(); for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };

function fxCard(refreshMinutes: number) {
  const fx = new FxNode({ refreshMinutes });
  fx.stringLiterals.from = "USD";
  return fx;
}
const to = (code: string) => ({ to: [code] });

describe("a connection card with an auto-refresh cadence", () => {
  it("keeps its answer when a wired input changes, says so, and asks on a refresh", async () => {
    const urls = rates();
    const fx = fxCard(60);
    fx.data(to("EUR"));
    await settle();
    expect(fx.data(to("EUR")).rate).toBe(0.9);

    const held = fx.data(to("GBP"));
    expect(urls).toHaveLength(1);
    expect(held.rate).toBe(0.9);
    // The amount stays in the currency the rate is for.
    expect(held.converted).toMatchObject({ display: "eur" });
    expect(connectionStore.isHeld(fx.id)).toBe(true);

    fx.data(to("EUR"));
    expect(connectionStore.isHeld(fx.id)).toBe(false);

    fx.data(to("GBP"));
    await refreshConnection(fx.id);
    fx.data(to("GBP"));
    await settle();
    expect(fx.data(to("GBP")).rate).toBe(0.75);
    expect(connectionStore.isHeld(fx.id)).toBe(false);
    expect(urls).toHaveLength(2);
    connectionStore.forget(fx.id);
  });

  it("asks at once at 0, and once the cadence is set to 0", async () => {
    const urls = rates();
    const fx = fxCard(0);
    fx.data(to("EUR"));
    await settle();
    fx.data(to("GBP"));
    expect(urls).toHaveLength(2);
    await settle();
    fx.refreshMinutes = 60;
    fx.data(to("EUR"));
    expect(urls).toHaveLength(2);
    fx.refreshMinutes = 0;
    fx.data(to("EUR"));
    expect(urls).toHaveLength(3);
  });

  it("asks at once when a cable is swapped for another, as an undo does in one pass", async () => {
    const urls = rates();
    const fx = fxCard(60);
    const [a, b] = [new ValueInputNode({}), new ValueInputNode({})];
    const editor = new GraphEditor<Schemes>();
    const engine = new DataflowEngine<Schemes>();
    editor.use(engine);
    setEditorRefs(editor, engine, { rerenderNode: async () => {} } as never);
    for (const n of [fx, a, b]) await editor.addNode(n as never);
    const wire = async (from: ValueInputNode) => {
      for (const c of [...editor.connectionsInto(fx.id)]) await editor.removeConnection(c.id);
      await editor.addConnection(new GraphConnection(from, "value", fx, "to") as never);
    };
    await wire(a);
    fx.data(to("EUR"));
    await settle();
    await wire(b);
    fx.data(to("GBP"));
    expect(connectionStore.isHeld(fx.id)).toBe(false);
    expect(urls).toHaveLength(2);
    await settle();
    connectionStore.forget(fx.id);
    await editor.removeNode(fx.id);
  });

  it("asks at once for an edit to the card itself", async () => {
    const urls = rates();
    const fx = fxCard(60);
    fx.data(to("EUR"));
    await settle();
    fx.stringLiterals.from = "CAD";
    fx.data(to("EUR"));
    expect(urls).toHaveLength(2);
    await settle();
    fx.stringLiterals.to = "GBP";
    fx.data({});
    expect(urls).toHaveLength(3);
    await settle();
    connectionStore.forget(fx.id);
  });

  it("holds nothing after a failed fetch", async () => {
    let up = false;
    const urls = rates(() => up);
    const fx = fxCard(60);
    fx.data(to("EUR"));
    await settle();
    up = true;
    fx.data(to("GBP"));
    expect(urls).toHaveLength(2);
    await settle();
    connectionStore.forget(fx.id);
  });

  it("lets what feeds it land after a refresh of every connection", async () => {
    const urls = rates();
    const fx = fxCard(60);
    fx.data(to("EUR"));
    await settle();
    await refreshAllConnections();
    fx.data(to("EUR"));
    fx.data(to("GBP"));
    expect(urls).toHaveLength(3);
    await settle();
    fx.data(to("EUR"));
    expect(urls).toHaveLength(3);
    connectionStore.forget(fx.id);
  });

  it("is never held inside a composite's run", async () => {
    const urls = rates();
    const fx = fxCard(60);
    fx.data(to("EUR"));
    await settle();
    await connectionStore.withoutHolding([fx.id], async () => { fx.data(to("GBP")); });
    expect(urls).toHaveLength(2);
    await settle();
    fx.data(to("EUR"));
    expect(connectionStore.isHeld(fx.id)).toBe(true);
    connectionStore.forget(fx.id);
  });

  it("Road Routes keeps its last table, and Weather its last place", async () => {
    const place = (name: string, lat: number) => ({ __frame: true, columns: [
      { name: "Place", type: "string", values: [name] }, { name: "Lat", type: "number", values: [lat] }, { name: "Lon", type: "number", values: [-97] },
    ] });
    const urls: string[] = [];
    globalThis.fetch = vi.fn(async (url: string | URL) => {
      urls.push(String(url));
      const body = String(url).includes("osrm")
        ? { code: "Ok", distances: [[160934.4]], durations: [[3600]], sources: [{ distance: 0 }], destinations: [{ distance: 0 }] }
        : { current: { temperature_2m: 20, weather_code: 0 }, daily: { time: [], weather_code: [] } };
      return { ok: true, status: 200, statusText: "OK", headers: { get: () => "application/json" }, text: async () => JSON.stringify(body) } as unknown as Response;
    }) as unknown as typeof fetch;
    const rr = new RoadRoutesNode({ refreshMinutes: 60 });
    const w = new WeatherNode({ refreshMinutes: 60 });
    const pass = async (name: string, lat: number) => {
      await w.data({ place: [place(name, lat)] });
      return (await rr.data({ from: [place(name, lat)], to: [place("Waco", 31.5)] })).routes;
    };
    await pass("Austin", 30);
    await settle();
    const before = await pass("Austin", 30);
    expect(before).not.toBe(null);
    expect(await pass("Houston", 29)).toBe(before);
    expect(urls).toHaveLength(2);
    expect(connectionStore.isHeld(w.id) && connectionStore.isHeld(rr.id)).toBe(true);
    connectionStore.forget(rr.id); connectionStore.forget(w.id);
  });
});

describe("a live card in a composite's many runs", () => {
  type Run = Record<string, unknown>;
  /** Input `x`, through the formula `via`, feeding a USD Currency card's `key` socket, whose `out` is the output. */
  async function around(fx: FxNode, key: string, init: ConstructorParameters<typeof CompositeNode>[0], out = "rate", via = "x") {
    const c = new CompositeNode(init);
    const x = new CompositeInputNode({ label: "X" });
    const y = new CompositeOutputNode({ label: "Y" });
    const f = new ExpressionNode({ expr: via });
    for (const n of [x, f, fx, y]) await c.internalEditor.addNode(n as unknown as Schemes["Node"]);
    await c.internalEditor.addConnection(new GraphConnection(x, "value", f, "x" as never) as unknown as Schemes["Connection"]);
    await c.internalEditor.addConnection(new GraphConnection(f, "result" as never, fx, key as never) as unknown as Schemes["Connection"]);
    await c.internalEditor.addConnection(new GraphConnection(fx, out as never, y, "value") as unknown as Schemes["Connection"]);
    const inId = c.addInputPort({ label: "X", exposure: "exposed", tier: "basic", internalNodeId: x.id });
    const outId = c.addOutputPort({ label: "Y", tier: "basic", internalNodeId: y.id });
    return { c, x, inId, outId };
  }
  const solve = async (c: CompositeNode, inputs: Record<string, unknown[]>) => { c.requestSolve(); return c.data(inputs) as Promise<Run>; };
  const refused = (v: unknown) => isSolError(v) && v.message.includes("different");

  it("By-Row says so where each row asks something else, and asks the service once", async () => {
    const urls = rates();
    const fx = fxCard(0);
    const { c, inId, outId } = await around(fx, "to", { runMode: "by-row" });
    c.byRowPortId = inId;
    const got = (await solve(c, { [inId]: [["EUR", "GBP", "JPY"]] }))[outId] as unknown[];
    expect(got).toHaveLength(3);
    expect(got.every(refused)).toBe(true);
    expect(c.stale).toBe(false);
    expect(urls).toHaveLength(1);
  });

  it("By-Row set to run live settles on the error without asking again and again", async () => {
    const urls = rates();
    const fx = fxCard(0);
    const { c, inId, outId } = await around(fx, "to", { runMode: "by-row", byRowLive: true });
    c.byRowPortId = inId;
    for (let i = 0; i < 5; i++) {
      const got = (await c.data({ [inId]: [["EUR", "", "GBP"]] }) as Run)[outId] as unknown[];
      expect(got.every(refused)).toBe(true);
      await settle();
    }
    expect(urls).toHaveLength(1);
  });

  it("rows that ask the same thing answer, whatever else differs by row", async () => {
    const urls = rates();
    const fx = fxCard(0);
    fx.stringLiterals.to = "EUR";
    const { c, inId, outId } = await around(fx, "amount", { runMode: "by-row" }, "converted");
    c.byRowPortId = inId;
    const got = (await solve(c, { [inId]: [[10, 20, 30]] }))[outId] as unknown[];
    expect(got).toMatchObject([9, 18, 27]);
    expect(urls).toHaveLength(1);

    const same = await around(fxCard(0), "to", { runMode: "by-row" });
    same.c.byRowPortId = same.inId;
    expect((await solve(same.c, { [same.inId]: [["EUR", "EUR"]] }))[same.outId]).toEqual([0.9, 0.9]);
  });

  it("Scenarios and Data Table say so too, and one scenario still answers", async () => {
    rates();
    const s = await around(fxCard(0), "to", { runMode: "scenarios" });
    s.c.setScenarioOverride(s.c.addScenario(), s.inId, "EUR");
    expect((await solve(s.c, {}))[s.outId]).toEqual([0.9]);
    s.c.setScenarioOverride(s.c.addScenario(), s.inId, "GBP");
    expect(((await solve(s.c, {}))[s.outId] as unknown[]).every(refused)).toBe(true);
    // Back to one question, it answers again.
    s.c.removeScenario(s.c.scenarios[1].id);
    expect((await solve(s.c, {}))[s.outId]).toEqual([0.9]);

    const d = await around(fxCard(0), "to", { runMode: "data-table" });
    d.c.setDataTableValues(d.inId, ["EUR", "GBP"]);
    expect(((await solve(d.c, {}))[d.outId] as unknown[]).every(refused)).toBe(true);
  });

  it("Monte Carlo and Goal Seek answer with that error, not a spread or a failed solve", async () => {
    rates();
    const code = 'IF(x > 0, "EUR", "GBP")';
    const m = await around(fxCard(0), "to", { runMode: "montecarlo" }, "rate", code);
    m.x.defaultValue = 0; m.x.uncertainty = 50;
    m.c.setMonteCarlo({ samples: 20 });
    expect(refused((await solve(m.c, {}))[m.outId])).toBe(true);
    const g = await around(fxCard(0), "to", { runMode: "goal-seek" }, "rate", code);
    g.x.defaultValue = 0;
    g.c.setGoalSeek({ target: 5 });
    expect(refused((await solve(g.c, {}))[g.outId])).toBe(true);
    expect(refused(g.c.goalSeekResult)).toBe(true);
  });

  it("a composite inside the run is held to it too, and a loose card beside it is not disturbed", async () => {
    rates();
    const inner = await around(fxCard(0), "to", { runMode: "single" });
    const c = new CompositeNode({ runMode: "by-row" });
    const x = new CompositeInputNode({ label: "X" }), y = new CompositeOutputNode({ label: "Y" }), z = new CompositeOutputNode({ label: "Z" });
    for (const n of [x, inner.c, y, z]) await c.internalEditor.addNode(n as unknown as Schemes["Node"]);
    const wire = (a: unknown, ao: string, b: unknown, bi: string) => c.internalEditor.addConnection(new GraphConnection(a as never, ao as never, b as never, bi as never) as unknown as Schemes["Connection"]);
    await wire(x, "value", inner.c, inner.inId); await wire(inner.c, inner.outId, y, "value"); await wire(x, "value", z, "value");
    const inId = c.addInputPort({ label: "X", exposure: "exposed", tier: "basic", internalNodeId: x.id });
    const yId = c.addOutputPort({ label: "Y", tier: "basic", internalNodeId: y.id }), zId = c.addOutputPort({ label: "Z", tier: "basic", internalNodeId: z.id });
    c.byRowPortId = inId;
    const got = await solve(c, { [inId]: [["EUR", "GBP"]] });
    expect((got[yId] as unknown[]).every(refused)).toBe(true);
    expect(got[zId]).toEqual(["EUR", "GBP"]);
  });

  it("an answer landing mid-run changes what a card downstream asks, which is no fault of the rows", async () => {
    const fx = fxCard(0);
    let passes = 0;
    const got = await connectionStore.oneQuestion([fx.id], async () => {
      passes++;
      for (const k of passes === 1 ? ["", "EUR"] : ["EUR", "EUR"]) { if (k && passes === 1) scheduleConnectionRecalc(fx.id); try { connectionStore.key(fx.id, k); } catch { return "refused"; } }
      return "answered";
    });
    expect([got, passes]).toEqual(["answered", 2]);
  });
});
