// [[C23]] calcModes, [[live-connections#Fetching in the background]]: Road Routes, every From to every To by road.
import { describe, it, expect, vi, afterEach } from "vitest";
import { RoadRoutesNode, GeocodeNode } from "../../../src/graph/nodes/connection";
import { routeBlocks, MAX_REQUESTS } from "../../../src/graph/roadProvider";
import { extractInit } from "../../../src/graph/nodeInit";
import { isSolError, solError, type SolError } from "../../../src/graph/errorValue";
import { connectionStore, refreshConnection, whenConnectionsSettled } from "../../../src/graph/connectionStore";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; vi.restoreAllMocks(); });

type Col = { name: string; type: string; values: unknown[]; unit?: { display?: string } };
const frame = (columns: Col[]) => ({ __frame: true, columns }) as never;
const depots = frame([
  { name: "Depot", type: "string", values: ["Austin", "Houston"] },
  { name: "Lat", type: "number", values: [30.27, 29.76] },
  { name: "Lon", type: "number", values: [-97.74, -95.37] },
]);
const stops = frame([
  { name: "Stop", type: "string", values: ["Waco", "Rig 7", "Island"] },
  { name: "Latitude", type: "number", values: [31.55, 31.0, 27.0] },
  { name: "Longitude", type: "number", values: [-97.15, -96.0, -94.0] },
]);

/** The route server, answering each request from what it asked: meters and seconds a route; Rig 7 has no road to
 *  Houston, and the Island lies 12 km from its nearest road. */
function routeServer() {
  const urls: string[] = [];
  globalThis.fetch = vi.fn(async (url: string | URL) => {
    urls.push(String(url));
    const q = new URL(String(url));
    const src = q.searchParams.get("sources")!.split(";").map(Number);
    const dst = q.searchParams.get("destinations")!.split(";").map(Number);
    const body = {
      code: "Ok",
      distances: src.map((s) => dst.map((d) => (s === 1 && d === src.length + 1 ? null : 1609.344 * (100 + 10 * s + d)))),
      durations: src.map((s) => dst.map((d) => (s === 1 && d === src.length + 1 ? null : 60 * (90 + s + d)))),
      sources: src.map(() => ({ distance: 30 })),
      destinations: dst.map((d) => ({ distance: d === src.length + 2 ? 12000 : 20 })),
    };
    return { ok: true, status: 200, statusText: "OK", headers: { get: () => "application/json" }, text: async () => JSON.stringify(body) } as unknown as Response;
  }) as unknown as typeof fetch;
  return urls;
}

const make = () => new RoadRoutesNode();
const col = (f: unknown, name: string) => (f as { columns: Col[] }).columns.find((c) => c.name === name)!;

describe("Road Routes", () => {
  it("splits a table into requests of at most 100 places, From blocks by To blocks", () => {
    const blocks = routeBlocks(10, 250);
    expect(blocks).toHaveLength(3);
    for (const b of blocks) expect(b.from[1] - b.from[0] + (b.to[1] - b.to[0])).toBeLessThanOrEqual(100);
    expect(blocks.map((b) => b.to)).toEqual([[0, 90], [90, 180], [180, 250]]);
    expect(routeBlocks(120, 120)).toHaveLength(9);
  });

  it("gives every From row with every To row, its road distance in mi and drive time in min", async () => {
    const urls = routeServer();
    const n = make();
    expect((await n.data({ from: [depots], to: [stops] })).routes).toBe(null);
    await whenConnectionsSettled([n.id]);
    const routes = (await n.data({ from: [depots], to: [stops] })).routes;
    expect(urls).toHaveLength(1);
    expect(col(routes, "Depot").values).toEqual(["Austin", "Austin", "Austin", "Houston", "Houston", "Houston"]);
    expect(col(routes, "Stop").values).toEqual(["Waco", "Rig 7", "Island", "Waco", "Rig 7", "Island"]);
    const dist = col(routes, "Road Distance");
    expect(dist.unit?.display).toBe("mi");
    expect(col(routes, "Drive Time").unit?.display).toBe("min");
    expect(dist.values.slice(0, 2)).toEqual([102, 103]);
    expect(col(routes, "Drive Time").values[3]).toBe(93);
    // No road from Houston to Rig 7, and the Island is 7.5 miles from any road: each says so instead of a number.
    const noRoad = dist.values[4] as SolError;
    expect(isSolError(noRoad) && noRoad.code).toBe("#N/A");
    expect(noRoad.message).toBe("No road joins Houston and Rig 7");
    expect((dist.values[2] as SolError).message).toBe("Island is 7.5 miles from the nearest road");
    // Another pass with the same places asks the server nothing.
    await n.data({ from: [depots], to: [stops] });
    expect(urls).toHaveLength(1);
  });

  it("asks nothing again when its places come back after an error, a blank or other places upstream", async () => {
    const urls = routeServer();
    const n = make(), here = { from: [depots], to: [stops] };
    await n.data(here);
    await whenConnectionsSettled([n.id]);
    const first = (await n.data(here)).routes;
    for (const gap of [solError("#VALUE!", "a formula broke"), null]) {
      await n.data({ from: [depots], to: [gap] });
      expect(connectionStore.getState(n.id).status).toBe("idle");
      expect((await n.data(here)).routes).toEqual(first);
      expect(connectionStore.getState(n.id)).toMatchObject({ status: "ok", rows: 6 });
    }
    expect(urls).toHaveLength(1);
    refreshConnection(n.id);
    await n.data(here);
    await whenConnectionsSettled([n.id]);
    expect(urls).toHaveLength(2);
  });

  it("reads each side by position, [name], [lat], [lon], and refuses one it can't before asking the server", async () => {
    const urls = routeServer();
    const n = make();
    const twoCols = frame([{ name: "Depot", type: "string", values: ["Austin"] }, { name: "Lat", type: "number", values: [30.27] }]);
    expect((await n.data({ from: [twoCols], to: [stops] })).routes).toMatchObject({ code: "#SHAPE!", message: "From needs a place per row: a name, a latitude and a longitude, in that order" });
    const swapped = frame([
      { name: "Depot", type: "string", values: ["Austin"] }, { name: "Lon", type: "number", values: [-97.74] }, { name: "Lat", type: "number", values: [30.27] },
    ]);
    expect(((await n.data({ from: [swapped], to: [stops] })).routes as SolError).message).toBe("From: the latitude of Austin (Lon) isn't a number from -90 to 90");
    expect(urls).toHaveLength(0);
  });

  it("routes a name's every copy, and says which names are copies and which are different places", async () => {
    routeServer();
    const n = make();
    const twice = frame([
      { name: "Home Base", type: "string", values: ["Mobile, AL", "Austin", "Mobile, AL"] },
      { name: "Lat", type: "number", values: [30.69, 30.27, 30.69] },
      { name: "Lon", type: "number", values: [-88.04, -97.74, -88.04] },
    ]);
    await n.data({ from: [twice], to: [stops] });
    await whenConnectionsSettled([n.id]);
    expect(col((await n.data({ from: [twice], to: [stops] })).routes, "Stop").values).toHaveLength(9);
    expect(n.repeats).toEqual([
      'Repeated in "From": Mobile, AL. Each copy gets its own routes. To keep one of each, run "From" through "Distinct" first, with "Home Base, Lat, Lon" as its "Columns".',
    ]);
    // Two real places in one named area: nothing to drop, so Distinct isn't suggested.
    const areas = (lats: number[]) => frame([
      { name: "Town", type: "string", values: lats.map(() => "Waco") }, { name: "Lat", type: "number", values: lats }, { name: "Lon", type: "number", values: lats.map(() => -97) },
    ]);
    const differ = 'Same name, different locations in "From": Waco. Each gets its own routes. When you join these routes to another table, match on the coordinates too.';
    await n.data({ from: [areas([31.5, 31.6])], to: [stops] });
    expect(n.repeats).toEqual([differ]);
    await n.data({ from: [areas([31.5, 31.6, 31.5])], to: [stops] });
    expect(n.repeats).toEqual([expect.stringMatching(/^Repeated in "From": Waco\..*Distinct/), differ]);
    await n.data({ from: [depots], to: [stops] });
    expect(n.repeats).toEqual([]);
  });

  it("refuses a table larger than the free server's fair use", async () => {
    routeServer();
    const many = (k: number) => frame([
      { name: "Name", type: "string", values: Array.from({ length: k }, (_, i) => `P${i}`) },
      { name: "Latitude", type: "number", values: Array.from({ length: k }, () => 30) },
      { name: "Longitude", type: "number", values: Array.from({ length: k }, () => -97) },
    ]);
    const n = new RoadRoutesNode();
    const r = (await n.data({ from: [many(500)], to: [many(500)] })).routes as SolError;
    expect(r.code).toBe("#DOMAIN!");
    expect(r.message).toContain(`at most ${MAX_REQUESTS}`);
  });

  it("takes Geocode's Place frame as it stands: [Place], [Lat], [Lon], [Time zone]", async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true, status: 200, statusText: "OK", headers: { get: () => "application/json" },
      text: async () => JSON.stringify({ results: [{ name: "Waco", admin1: "Texas", country: "United States", latitude: 31.55, longitude: -97.15, timezone: "America/Chicago" }] }),
    }) as unknown as Response) as unknown as typeof fetch;
    const g = new GeocodeNode();
    g.stringLiterals.place = "Waco";
    g.data({});
    await whenConnectionsSettled([g.id]);
    const found = g.data({}).found;
    expect((found as { columns: Col[] }).columns.map((c) => [c.name, c.values[0]])).toEqual([
      ["Place", "Waco, Texas, United States"], ["Lat", 31.55], ["Lon", -97.15], ["Time zone", "America/Chicago"],
    ]);
    routeServer();
    const n = make();
    await n.data({ from: [depots], to: [found] });
    await whenConnectionsSettled([n.id]);
    const routes = (await n.data({ from: [depots], to: [found] })).routes;
    expect(col(routes, "Place").values).toEqual(["Waco, Texas, United States", "Waco, Texas, United States"]);
    expect(col(routes, "Road Distance").values).toEqual([102, 112]);
  });

  it("saves its refresh cadence", () => {
    expect(extractInit(new RoadRoutesNode({ refreshMinutes: 10080 }))).toMatchObject({ refreshMinutes: 10080 });
  });
});
