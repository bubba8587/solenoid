// [[obsidian-plugin]], [[C67]] mdbaseCeiling, [[frame-model#The Cube value]], [[obsidian-plugin#The app reads the picks]]
import { describe, it, expect } from "vitest";
import { parsePluginColumnTypes, parsePluginColumnUnits, parsePluginNestedTables } from "../../src/graph/pluginColumnTypes";
import { stampPluginFrameUnits } from "../../src/graph/unitColumn";

describe("the plugin's picked column types", () => {
  it("reads columnTypes, property then column, keeping only real types", () => {
    const text = JSON.stringify({ palette: "Orchard", look: true, columnTypes: { budget: { item: "string", cost: "number", ordered: "date", paid: "logical", odd: "frame" }, junk: "no", empty: {} } });
    expect(parsePluginColumnTypes(text)).toEqual({ budget: { item: "string", cost: "number", ordered: "date", paid: "logical" } });
  });

  it("reads columnUnits, property then column, dropping none and blanks", () => {
    const text = JSON.stringify({ columnUnits: { budget: { cost: "usd", qty: "custom:widgets", blank: "", none: "none" }, bad: 12 } });
    expect(parsePluginColumnUnits(text)).toEqual({ budget: { cost: "usd", qty: "custom:widgets" } });
    expect(parsePluginColumnUnits("{")).toEqual({});
  });

  it("stamps built-in and custom plugin column units onto unitless number columns", () => {
    const frame: { columns: { name: string; type: string; unit?: { dim: Record<string, number>; display?: string } }[] } = {
      columns: [
        { name: "item", type: "string" },
        { name: "cost", type: "number" },
        { name: "qty", type: "number" },
      ],
    };
    const stamped = stampPluginFrameUnits(frame, { cost: "usd", qty: "custom:widgets", item: "usd" });
    expect(stamped.columns[0].unit).toBeUndefined();
    expect(stamped.columns[1].unit?.display).toBe("usd");
    expect(stamped.columns[2].unit).toEqual({ dim: { "custom:widgets": 1 }, display: "widgets" });
  });

  it("reads each note's nested-table picks, per property, per records path", () => {
    const text = JSON.stringify({ nestedTables: { "Log/Mon.md": { tasks: { '[0,"items"]': { frame: true, types: { hours: "number", odd: "frame" } } }, junk: 3 }, bad: [] } });
    expect(parsePluginNestedTables(text)).toEqual({ "Log/Mon.md": { tasks: { '[0,"items"]': { frame: true, types: { hours: "number" } } } } });
    expect(parsePluginNestedTables("{")).toEqual({});
  });

  it("is empty for a malformed or pick-less file", () => {
    expect(parsePluginColumnTypes("{")).toEqual({});
    expect(parsePluginColumnTypes(JSON.stringify({ look: true }))).toEqual({});
    expect(parsePluginColumnTypes(JSON.stringify({ columnTypes: [] }))).toEqual({});
  });
});
