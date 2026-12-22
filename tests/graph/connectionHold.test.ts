// [[C23]] calcModes, [[live-connections#A cadence holds wired changes]]
import { describe, it, expect, vi, afterEach } from "vitest";
import { FxNode, RoadRoutesNode, WeatherNode } from "../../src/graph/nodes/connection";
import { connectionStore, refreshConnection, refreshAllConnections, whenConnectionsSettled } from "../../src/graph/connectionStore";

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
