// [[C23]] calcModes, [[live-connections#Fetching in the background]]: Road Routes, every From to every To by road.
import { describe, it, expect, vi, afterEach } from "vitest";
import { RoadRoutesNode } from "../../../src/graph/nodes/connection";
import { routeBlocks, MAX_REQUESTS } from "../../../src/graph/roadProvider";
import { extractInit } from "../../../src/graph/nodeInit";
import { isSolError, type SolError } from "../../../src/graph/errorValue";
import { whenConnectionsSettled } from "../../../src/graph/connectionStore";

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

const make = () => {
  const n = new RoadRoutesNode();
  Object.assign(n.stringLiterals, { fromLat: "Lat", fromLon: "Lon", toLat: "Latitude", toLon: "Longitude" });
  return n;
};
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

  it("refuses a column it can't read before asking the server anything", async () => {
    const urls = routeServer();
    const n = make();
    n.stringLiterals.fromLat = "";
    expect(((await n.data({ from: [depots], to: [stops] })).routes as SolError).message).toBe("Choose From's latitude column");
    n.stringLiterals.fromLat = "Latt";
    expect((await n.data({ from: [depots], to: [stops] })).routes).toMatchObject({ code: "#REF!", message: 'From has no column "Latt"' });
    n.stringLiterals.fromLat = "Depot";
    expect(((await n.data({ from: [depots], to: [stops] })).routes as SolError).message).toBe("From: Depot for Austin isn't a number from -90 to 90");
    expect(urls).toHaveLength(0);
  });

  it("refuses a table larger than the free server's fair use", async () => {
    routeServer();
    const many = (k: number) => frame([
      { name: "Latitude", type: "number", values: Array.from({ length: k }, () => 30) },
      { name: "Longitude", type: "number", values: Array.from({ length: k }, () => -97) },
    ]);
    const n = new RoadRoutesNode();
    Object.assign(n.stringLiterals, { fromLat: "Latitude", fromLon: "Longitude", toLat: "Latitude", toLon: "Longitude" });
    const r = (await n.data({ from: [many(500)], to: [many(500)] })).routes as SolError;
    expect(r.code).toBe("#DOMAIN!");
    expect(r.message).toContain(`at most ${MAX_REQUESTS}`);
  });

  it("saves its refresh cadence", () => {
    expect(extractInit(new RoadRoutesNode({ refreshMinutes: 10080 }))).toMatchObject({ refreshMinutes: 10080 });
  });
});
