// [[C28]] literalsIffEditable, [[canvas-interactions#Copy an object]]
import { describe, expect, it } from "vitest";
import { freed } from "../../src/graph/objectCopy";
import { frameFromInputText, frameSourceToText, makeCube, type FrameValue } from "../../src/graph/frame";
import { CubeInputNode, FormatControllerNode, FrameInputNode, ListInputNode, TableInputNode } from "../../src/graph/nodeClasses";
import { applyFcUnit } from "../../src/graph/unitBridge";
import { solDate } from "../../src/graph/dateValue";
import { solError } from "../../src/graph/errorValue";
import { matrixUnitOf } from "../../src/graph/unitValue";
import type { ElemFamily } from "../../src/graph/valuePopup";

type Answers = { data: (i: Record<string, unknown[]>) => Record<string, unknown> };
const answer = (v: unknown, elem?: ElemFamily) => {
  const [card] = freed(v, elem).cards;
  return Object.values((card as unknown as Answers).data({}))[0];
};
const column = (f: FrameValue, name: string) => { const { type, values, unit } = f.columns.find((c) => c.name === name)!; return { type, values, unit }; };

describe("a copied object is the same object on its own card", () => {
  it("a list of each type", () => {
    for (const list of [["Dallas, TX", 'say "hi"', null, "x; y"], [1, -2.5, null, 1e21, 0.1 + 0.2], [true, false, null, true], [solDate(46023), solDate(46023.51), solDate(3)]]) {
      expect(freed(list).cards[0]).toBeInstanceOf(ListInputNode);
      expect(answer(list)).toEqual(list);
    }
    expect(answer([null, 46023], "date")).toEqual([null, solDate(46023)]);
  });

  it("a list in a unit comes with the Format Controller that gives it", () => {
    const km = applyFcUnit([1, 2.5], "km") as unknown[];
    const { cards } = freed(km);
    const fc = cards[1] as FormatControllerNode;
    expect([fc.unit, fc.hostNodeId, fc.socketKey, fc.side]).toEqual(["km", cards[0].id, "list", "output"]);
    expect(applyFcUnit(answer(km), fc.unit)).toEqual(km);
  });

  it("a table, with its unit", () => {
    const text = [["a, b", ""], ["c", "d"]];
    expect(freed(text).cards[0]).toBeInstanceOf(TableInputNode);
    expect(answer(text)).toEqual([["a, b", null], ["c", "d"]]);
    const usd = answer(applyFcUnit([[1, 2], [3, 4]], "usd"));
    expect(usd).toEqual([[1, 2], [3, 4]]);
    expect(matrixUnitOf(usd)?.display).toBe("usd");
  });

  it("a Frame, with its names, types and units", () => {
    const f = frameFromInputText(frameSourceToText([
      { name: "Place", type: "string", cells: ["Dallas, TX", "", "1"] },
      { name: "Far", type: "number", cells: ["1.5", "", "3"], unit: "km" },
      { name: "Cost", type: "number", cells: ["1", "2", "3"], unit: "usd" },
      { name: "When", type: "date", cells: ["01-Jan-2026", "46023.25", ""] },
      { name: "Ok", type: "logical", cells: ["TRUE", "", "FALSE"] },
    ]));
    expect(freed(f).cards[0]).toBeInstanceOf(FrameInputNode);
    const back = answer(f) as FrameValue;
    expect(back.columns.map((c) => c.name)).toEqual(f.columns.map((c) => c.name));
    for (const c of f.columns) expect(column(back, c.name)).toEqual(column(f, c.name));
    expect(freed(f).text.split("\n")[1]).toBe("Dallas, TX\t1.5\t1\t01-Jan-2026\tTRUE");
  });

  it("a Cube, with what its cells nest", () => {
    const inner = frameFromInputText(frameSourceToText([{ name: "Due", type: "date", cells: ["02-Feb-2026"] }, { name: "N", type: "number", cells: ["4"] }]));
    const cube = makeCube([
      { name: "Task", type: "string", cells: ["a", "b"] },
      { name: "Tags", cells: [["x", "y"], []] },
      { name: "When", type: "date", cells: [46023, null] },
      { name: "Rows", cells: [inner, makeCube([{ name: "k", type: "string", cells: ["one", "two"] }])] },
    ]);
    expect(freed(cube).cards[0]).toBeInstanceOf(CubeInputNode);
    const bare = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, x) => (k === "raw" ? undefined : x)));
    expect(bare(answer(cube))).toEqual(bare(cube));
  });

  it("refuses what no Input card holds, and says when blanks at the end go", () => {
    expect(() => freed([1, "a"])).toThrow("mix types");
    expect(() => freed([...(applyFcUnit([1], "km") as unknown[]), ...(applyFcUnit([1], "usd") as unknown[])])).toThrow("mix units");
    expect(() => freed([1, Infinity])).toThrow("infinite");
    expect(answer([[1], [2, 3]])).toEqual([[1, null], [2, 3]]);
    expect(freed([1, null]).note).toMatch(/blanks/);
    expect(freed([1, solError("#N/A", "none")]).text).toBe("1\n#N/A");
  });
});
