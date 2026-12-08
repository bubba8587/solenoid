// [[B18]] safeToShare, [[dashboards-and-html-pages#Page windows]]
import { describe, it, expect } from "vitest";
import { buildPagePayload, decodePayload, encodePayload } from "../../src/graph/pageWindowPayload";
import { HtmlPageNode } from "../../src/graph/nodes/htmlPage";
import type { FrameValue } from "../../src/graph/frame";

describe("what a page window is sent", () => {
  const node = (values: Record<string, unknown>) => {
    const n = new HtmlPageNode({ fileName: "p.html", sideVars: Object.keys(values) });
    (n as unknown as { _values: Map<string, unknown> })._values = new Map(Object.entries(values));
    n.render = { body: "<p></p>", css: "", scripts: [] };
    return n;
  };
  const opts = { body: "<p></p>", scripts: [], annotation: () => undefined, sourceOf: () => "src", theme: { mode: "dark", vars: {} } };

  it("keeps the numbers JSON has no word for", () => {
    const back = decodePayload(encodePayload({ title: "t", css: "", body: "", scripts: [], slots: { a: { value: [NaN, Infinity, -Infinity, 2] } }, values: {}, theme: { mode: "dark", vars: {} }, fileName: "" }));
    expect(back.slots.a.value).toEqual([NaN, Infinity, -Infinity, 2]);
  });

  it("gives a script a table as rows, and draws it with its columns as they are", async () => {
    const frame = { __frame: true, columns: [{ name: "Region", type: "string", values: ["East"] }, { name: "Amount", type: "number", values: [150] }] } as FrameValue;
    const p = await buildPagePayload(node({ sales: frame, total: 3, unwired: undefined }), opts);
    expect(p.values).toEqual({ sales: [{ Region: "East", Amount: 150 }], total: 3 });
    expect((p.slots.sales.value as FrameValue).columns.map((c) => c.name)).toEqual(["Region", "Amount"]);
    expect(Object.keys(p.slots)).toEqual(["sales", "total"]);
  });
});
