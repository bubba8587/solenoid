// [[C96]] chartOptionsAreMatplotlib, [[C100]] chartIsAValue, [[chart-figures]], [[frame-verbs]]
import { describe, it, expect } from "vitest";
import { TimelineNode } from "../../src/graph/nodes/control";
import { ChartBuilderNode, ChartNode } from "../../src/graph/nodes/visual";
import { PivotNode } from "../../src/graph/nodes/frame";
import { jsDateToSerial } from "../../src/graph/nodes/date";
import { isFrameValue, type FrameValue } from "../../src/graph/frame";
import { readFrame } from "../../src/graph/frameBackend";
import type { ChartValue } from "../../src/graph/chartValue";

async function asFrame(v: unknown): Promise<FrameValue> {
  const f = await readFrame(v);
  if (!isFrameValue(f)) throw new Error("expected FrameValue");
  return f;
}

function dateSerial(y: number, m: number, d: number): number {
  return Math.floor(jsDateToSerial(new Date(Date.UTC(y, m - 1, d))));
}

describe("TimelineNode", () => {
  const sampleFrame: FrameValue = {
    __frame: true,
    columns: [
      { name: "Date", type: "date", values: [dateSerial(2025, 1, 15), dateSerial(2025, 2, 10), dateSerial(2025, 4, 5)] },
      { name: "Region", type: "string", values: ["East", "East", "West"] },
      { name: "Sales", type: "number", values: [100, 200, 300] },
    ],
  };

  it("passes all rows and emits an all-TRUE mask when no range is selected", async () => {
    const tl = new TimelineNode();
    const out = tl.data({ frame: [sampleFrame] });
    expect(tl.cachedDateColumns).toEqual(["Date"]);
    expect(tl.cachedMinDate).toBe(dateSerial(2025, 1, 15));
    expect(tl.cachedMaxDate).toBe(dateSerial(2025, 4, 5));
    expect(out.mask).toEqual([true, true, true]);
    const res = await asFrame(out.result);
    expect(res.columns[2].values).toEqual([100, 200, 300]);
  });

  it("filters rows to [startDate, endDate] and emits a matching logical mask for PIVOTBY", async () => {
    const tl = new TimelineNode({
      selectedColumn: "Date",
      startDate: dateSerial(2025, 1, 1),
      endDate: dateSerial(2025, 3, 31),
    });
    const out = tl.data({ frame: [sampleFrame] });
    expect(out.mask).toEqual([true, true, false]);
    const res = await asFrame(out.result);
    expect(res.columns[2].values).toEqual([100, 200]);

    // Wiring the mask into PivotNode's Filter input narrows the pivot to Q1 rows only.
    const pivot = new PivotNode();
    const pOut = pivot.data({
      frame: [sampleFrame],
      rowFields: [["Region"]],
      values: [["Sales"]],
      filter: [out.mask],
    });
    const pFrame = await asFrame(pOut.frame);
    expect(pFrame.columns[0].values).toEqual(["East"]);
    expect(pFrame.columns[1].values).toEqual([300]);
  });
});

describe("Chart Builder Recharts 3 options and axisFormat inheritance", () => {
  it("emits and parses the new Recharts 3 options on ChartBuilderNode -> ChartNode", () => {
    const cb = new ChartBuilderNode({ target: "line" });
    cb.stringLiterals.curve = "monotone";
    cb.stringLiterals.connect_nulls = "on";
    cb.stringLiterals.reversed = "on";
    cb.literals.tick_angle = -30;
    cb.stringLiterals.legend_pos = "top";
    cb.stringLiterals.sync_id = "board1";
    const { result: options } = cb.data({});
    expect(options).toContain("curve=monotone");
    expect(options).toContain("connect_nulls=on");
    expect(options).toContain("reversed=on");
    expect(options).toContain("tick_angle=-30");
    expect(options).toContain("legend_pos=top");
    expect(options).toContain("sync_id=board1");

    const chart = new ChartNode({ op: "line" });
    const frame: FrameValue = {
      __frame: true,
      columns: [
        { name: "X", type: "string", values: ["A", "B", "C"] },
        { name: "Y", type: "number", values: [1, 2, 3] },
      ],
    };
    const { chart: val } = chart.data({ values: [frame], options: [options] }) as { chart: ChartValue };
    expect(val.options?.curve).toBe("monotone");
    expect(val.options?.connect_nulls).toBe(true);
    expect(val.options?.reversed).toBe(true);
    expect(val.options?.tick_angle).toBe(-30);
    expect(val.options?.legend_pos).toBe("top");
    expect(val.options?.sync_id).toBe("board1");
  });

  it("inherits axisFormat=percent only when all plotted numeric columns share percent format with no unit", () => {
    const pctFrame: FrameValue = {
      __frame: true,
      columns: [
        { name: "Team", type: "string", values: ["A", "B"] },
        { name: "Share", type: "number", values: [0.4, 0.85], format: { format: "percent", unit: "none" } },
      ],
    };
    const chart1 = new ChartNode({ op: "column" });
    const out1 = chart1.data({ values: [pctFrame] }) as { chart: ChartValue };
    expect(out1.chart.axisFormat).toBe("percent");

    const mixedFrame: FrameValue = {
      __frame: true,
      columns: [
        { name: "Team", type: "string", values: ["A", "B"] },
        { name: "Share", type: "number", values: [0.4, 0.85], format: { format: "percent", unit: "none" } },
        { name: "Count", type: "number", values: [10, 20] },
      ],
    };
    const chart2 = new ChartNode({ op: "column" });
    const out2 = chart2.data({ values: [mixedFrame] }) as { chart: ChartValue };
    expect(out2.chart.axisFormat).toBeUndefined();
  });
});
