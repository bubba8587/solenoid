// [[C23]] calcModes, [[live-connections#Service providers]]: Geocode, one name or a list of them.
import { describe, it, expect, vi, afterEach } from "vitest";
import { GeocodeNode } from "../../../src/graph/nodes/connection";
import { MAX_LOOKUPS } from "../../../src/graph/geocodeProvider";
import { refreshConnection, whenConnectionsSettled, connectionStore } from "../../../src/graph/connectionStore";
import { solError } from "../../../src/graph/errorValue";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function gazetteer(down: string[] = []) {
  const asked: string[] = [];
  globalThis.fetch = vi.fn(async (url: string | URL) => {
    const name = new URL(String(url)).searchParams.get("name")!;
    asked.push(name);
    const ok = !down.includes(name);
    const results = name === "Bosie" ? undefined : [1, 2].map((k) => ({ name, admin1: `Region ${k}`, latitude: name.length + k, longitude: -k, timezone: "America/Boise" }));
    return { ok, status: ok ? 200 : 429, statusText: ok ? "OK" : "Too Many", headers: { get: () => "application/json" }, text: async () => JSON.stringify({ results }) } as unknown as Response;
  }) as unknown as typeof fetch;
  return asked;
}
type Col = { name: string; values: unknown[] };
const col = (f: unknown, name: string) => (f as { columns: Col[] }).columns.find((c) => c.name === name)?.values;
async function look(n: GeocodeNode, place: unknown) {
  n.data({ place: [place] });
  await whenConnectionsSettled([n.id]);
  return n.data({ place: [place] }).found;
}

describe("Geocode", () => {
  it("gives one name its one row, by the pick, with no Searched column", async () => {
    gazetteer();
    const n = new GeocodeNode({ pickedLabel: "Boise, Region 2" });
    const f = await look(n, "Boise");
    expect(col(f, "Place")).toEqual(["Boise, Region 2"]);
    expect(col(f, "Searched")).toBeUndefined();
    expect(n.matches).toHaveLength(2);
  });

  it("gives a list a row per name in order, asking once for each different one", async () => {
    const asked = gazetteer();
    const n = new GeocodeNode();
    const bad = solError("#VALUE!", "upstream");
    const f = await look(n, ["Boise", null, "Bosie", " Boise ", bad]);
    expect(asked).toEqual(["Boise", "Bosie"]);
    expect(col(f, "Searched")).toEqual(["Boise", null, "Bosie", "Boise", bad]);
    expect(col(f, "Lat")).toMatchObject([6, null, { code: "#N/A", message: 'No place found for "Bosie"' }, 6, { message: "upstream" }]);
    expect(connectionStore.getState(n.id).message).toBe("1 of 2 not found: Bosie");
    expect(n.frameShape().columns.map((c) => c.name)).toEqual(["Place", "Lat", "Lon", "Time zone", "Searched"]);
  });

  it("asks only for a name the list gained, and for all of them after a refresh", async () => {
    const asked = gazetteer();
    const n = new GeocodeNode();
    const first = await look(n, ["Boise"]);
    // The last whole table stands until the new name lands.
    expect(n.data({ place: [["Boise", "Austin"]] }).found).toBe(first);
    await whenConnectionsSettled([n.id]);
    expect(col(n.data({ place: [["Boise", "Austin"]] }).found, "Lat")).toEqual([6, 7]);
    expect(asked).toEqual(["Boise", "Austin"]);
    await refreshConnection(n.id);
    await look(n, ["Boise", "Austin"]);
    expect(asked).toHaveLength(4);
  });

  it("says which names a failed request cut off", async () => {
    gazetteer(["Austin"]);
    const n = new GeocodeNode();
    const f = await look(n, ["Boise", "Austin"]);
    expect(col(f, "Lat")).toMatchObject([6, { code: "#ERROR!" }]);
    expect(connectionStore.getState(n.id).status).toBe("error");
  });

  it("refuses a list past the limit before asking", async () => {
    const asked = gazetteer();
    const f = await look(new GeocodeNode(), Array.from({ length: MAX_LOOKUPS + 1 }, (_, i) => `P${i}`));
    expect(f).toMatchObject({ code: "#DOMAIN!" });
    expect(asked).toHaveLength(0);
  });
});
