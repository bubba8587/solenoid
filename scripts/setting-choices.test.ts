// [[C26]] opArgDistinct, [[mcp-server#The tools]]
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
// @ts-expect-error a plain .mjs script, untyped
import { OUT, settingChoices, settingShapes, render } from "./setting-choices.mjs";
import choices from "../src/graph/settingChoices.json";
import shapes from "../src/graph/settingShapes.json";
import { readCards } from "../src/graph/agent/cards";
import { plainValue, runGraph } from "../src/graph/agent/runGraph";
import { readTextForm } from "../src/graph/textForm";
import { FLAT_CATALOG } from "../src/graph/catalogUtils";
import { validateText } from "../src/graph/graphValidate";

describe("setting choices", () => {
  it("the table is current with the card classes' types (run node scripts/setting-choices.mjs)", () => {
    expect(readFileSync(OUT as string, "utf8")).toBe((render as (c: unknown) => string)((settingChoices as () => unknown)()));
  });

  it("every card starts on one of its setting's choices", () => {
    const off: string[] = [];
    for (const leaf of FLAT_CATALOG.values()) {
      const inst = leaf.create() as unknown as Record<string, unknown>;
      const ctor = (inst as object).constructor.name;
      for (const [field, allowed] of Object.entries((choices as Record<string, Record<string, string[]>>)[ctor] ?? {})) {
        const v = inst[field];
        if (typeof v === "string" && !allowed.includes(v)) off.push(`${ctor}.${field} = ${v}`);
      }
    }
    expect(off).toEqual([]);
  });

  it("the validator refuses a setting outside its choices and names them", () => {
    const { issues } = validateText(`J: JoinNode how="leftouter"\nS: SortFrameNode dir="desc"\n---\n{}`);
    expect(issues.map((i) => i.message)).toEqual(['unknown how "leftouter" for JoinNode. Values: anti, asof, cross, inner, left, outer, right, semi.']);
  });
});

describe("setting shapes", () => {
  it("the table is current with the card classes' types (run node scripts/setting-choices.mjs)", () => {
    const file = (OUT as string).replace("settingChoices", "settingShapes");
    expect(readFileSync(file, "utf8")).toBe((render as (c: unknown) => string)((settingShapes as () => unknown)()));
  });

  it("every card's entry gives the shape of each", () => {
    // A few are written out by hand, for what the types can't say (`SHAPES`, `aiGrounding.ts`).
    const byHand = new Set(["controlList", "limitList", "board", "boxColors", "boxStyles", "boxViews"]);
    const offered = new Set([...FLAT_CATALOG.values()].filter((l) => !l.hidden).map((l) => (l.create() as object).constructor.name));
    const missing: string[] = [];
    for (const [card, fields] of Object.entries(shapes as Record<string, Record<string, string>>)) {
      if (!offered.has(card)) continue;
      const { text } = readCards([`\`${card}\``]);
      for (const [field, shape] of Object.entries(fields)) if (!text.includes(byHand.has(field) ? `\n- ${field}: ` : `\n- ${field}: \`${shape}\``)) missing.push(`${card}.${field}`);
    }
    expect(missing).toEqual([]);
    expect(Object.keys(shapes).filter((c) => offered.has(c)).length).toBeGreaterThan(20);
  });

  it("one built another way is refused with the shape; built right, it passes and sorts", async () => {
    const text = (assigned: string) => `I: ListInputNode dataType="string" valueKeys=["v0"] str:v0="B, A"\nC: CategorizeNode assigned=${assigned} str:categories="Food" items<-I.list\n---\n{"v":2}\n`;
    for (const wrong of ['{"Food":["A"]}', '[{"category":"Food"}]', '"Food"']) {
      const said = validateText(text(wrong)).issues.map((i) => i.message);
      expect(said, wrong).toEqual([expect.stringContaining(`assigned on CategorizeNode is ${shapes.CategorizeNode.assigned}. As written it would be read as nothing.`)]);
    }
    const right = text('[["Food",["A"]]]');
    expect(validateText(right).issues).toEqual([]);
    const out = plainValue(await runGraph(readTextForm(right) as unknown as Parameters<typeof runGraph>[0], { byName: true })) as { C: { frame: unknown } };
    expect(out.C.frame).toEqual([{ Item: "A", Category: "Food" }, { Item: "B", Category: "" }]);
  });
});
