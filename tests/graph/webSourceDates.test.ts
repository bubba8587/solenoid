// [[C44]] dateSerials, [[live-connections#Dates and column types of a file]]
// Web Source reads a CSV's dates in its Dates order and takes the popup's column type picks, as Local File does.
import { afterEach, describe, it, expect } from "vitest";
import { WebSourceNode } from "../../src/graph/nodes/connection";
import { extractInit } from "../../src/graph/nodeInit";
import type { FrameValue } from "../../src/graph/frame";

const csv = "When,Zip,Amt\n1/2/2026,02134,5.50\n3/4/2026,10001,7\n";
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

async function read(init: ConstructorParameters<typeof WebSourceNode>[0], body = csv): Promise<{ node: WebSourceNode; frame: FrameValue }> {
  globalThis.fetch = (async () => ({ ok: true, status: 200, statusText: "OK", headers: { get: () => "text/csv" }, text: async () => body })) as unknown as typeof fetch;
  const node = new WebSourceNode({ url: "https://example.com/data.csv", ...init });
  (node as unknown as { inflightKey: string }).inflightKey = "k";
  const out = await (node as unknown as { fetchFrame(ref: string, key: string): Promise<{ frame: FrameValue }> }).fetchFrame(node.url, "k");
  return { node, frame: out.frame };
}
const col = (f: FrameValue, n: string) => f.columns.find((c) => c.name === n)!;

describe("Web Source's dates and column types", () => {
  it("Auto leaves numbers-alone dates as text; MDY and DMY read them as dates", async () => {
    expect(col((await read({})).frame, "When").type).toBe("string");
    const mdy = col((await read({ dateOrder: "MDY" })).frame, "When");
    const dmy = col((await read({ dateOrder: "DMY" })).frame, "When");
    expect([mdy.type, dmy.type]).toEqual(["date", "date"]);
    expect(mdy.values[0]).toBe(Date.UTC(2026, 0, 2) / 86400000 + 25569);
    expect(dmy.values[0]).toBe(Date.UTC(2026, 1, 1) / 86400000 + 25569);
  });

  it("a two-digit year reads only with Two-digit years on, in a picked Date column too, and the setting saves", async () => {
    const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86400000 + 25569;
    const short = "When,Made,Amt\n1/2/26,15-Mar-85,5\n3/4/26,2-Jan-27,7\n";
    const off = (await read({ dateOrder: "MDY" }, short)).frame;
    expect([col(off, "When").type, col(off, "Made").type]).toEqual(["string", "string"]);
    const { node, frame } = await read({ dateOrder: "MDY", shortYears: true }, short);
    expect(col(frame, "When").values).toEqual([day(2026, 1, 2), day(2026, 3, 4)]);
    expect(col(frame, "Made").values).toEqual([day(1985, 3, 15), day(2027, 1, 2)]);
    expect(extractInit(node)).toMatchObject({ dateOrder: "MDY", shortYears: true });
    // With no order picked, the numeric column waits as text, and is #AMBIGUOUS! once told it is dates.
    const auto = (await read({ shortYears: true }, short)).frame;
    expect([col(auto, "When").type, col(auto, "Made").type]).toEqual(["string", "date"]);
    const told = (await read({ shortYears: true, columnTypes: { When: "date" } }, short)).frame;
    expect(col(told, "When").values.map((v) => (v as { code: string }).code)).toEqual(["#AMBIGUOUS!", "#AMBIGUOUS!"]);
  });

  it("a picked column type reads the column again from its text, and both settings save", async () => {
    const plain = await read({});
    expect([col(plain.frame, "Zip").values, col(plain.frame, "Amt").values]).toEqual([["02134", "10001"], [5.5, 7]]);
    expect([plain.node.readTypes.Zip, plain.node.readTypes.Amt]).toEqual(["string", "number"]);
    const { node, frame } = await read({ dateOrder: "MDY", columnTypes: { Zip: "number", Amt: "string", Bad: "nope" as never } });
    expect([col(frame, "Zip").values, col(frame, "Amt").values]).toEqual([[2134, 10001], ["5.50", "7"]]);
    expect(node.columnTypes).toEqual({ Zip: "number", Amt: "string" });
    expect(extractInit(node)).toMatchObject({ dateOrder: "MDY", columnTypes: { Zip: "number", Amt: "string" } });
  });
});
