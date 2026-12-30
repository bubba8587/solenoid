// [[B16]] oneFormulaSurface
// Tags are the words people mean a card by: each one, typed into the Add menu, lists its card first.
import { describe, it, expect } from "vitest";
import { searchLeaves, isCategory, isPair } from "../../src/graph/catalogSearch";
import { cachedCatalog, cachedLeaves } from "./catalogFixture";
import { CARD_TAGS, FIRST_PICKS } from "../../src/graph/catalogTags";
import { FUNCTION_ARITY, LEGACY_ALIASES } from "../../src/graph/excelFunctions";
import { NODE_EXCEL } from "../../src/graph/nodeExcel";
import { packFormulaNames } from "../../src/graph/formulaExtensions";
import type { CatalogEntry, NodeCatalogEntry } from "../../src/graph/AddNodeMenu";

const catalog = cachedCatalog(false);
const leaves = cachedLeaves(false);
const labels = new Map<string, string>();
const walk = (es: CatalogEntry[]): void => {
  for (const e of es) {
    if (isCategory(e) || isPair(e)) walk(e.children);
    else labels.set(e.type, e.label);
  }
};
walk(catalog);
const cardOf = (leaf: NodeCatalogEntry) => (leaf.places ?? leaf.type).split("__")[0];
const all = Object.entries(CARD_TAGS).flatMap(([type, tags]) => tags.map((tag) => [tag, type] as const));

it("one letter lists a card whose name starts with it first", () => {
  const wrong = [..."abcdefghijklmnopqrstuvwxyz"].map((q) => [q, searchLeaves(leaves, q)[0]?.label ?? ""])
    .filter(([q, label]) => !label.replace(/^[^\p{L}\p{N}]+/u, "").toLowerCase().startsWith(q));
  expect(wrong).toEqual([]);
});

it.each(FIRST_PICKS)("%s wins every start of its name", (type) => {
  const label = labels.get(type)!.toLowerCase(), earlier = FIRST_PICKS.slice(0, FIRST_PICKS.indexOf(type));
  const lost = [...label].map((_, i) => label.slice(0, i + 1)).filter((q) => q.trim() === q)
    .map((q) => [q, searchLeaves(leaves, q)[0]!.type])
    .filter(([q, got]) => got !== type && labels.get(got)?.toLowerCase() !== q && !earlier.some((t) => t === got && labels.get(t)!.toLowerCase().startsWith(q)));
  expect(lost).toEqual([]);
});

describe("card tags", () => {
  it("name cards that exist", () => {
    expect(Object.keys(CARD_TAGS).filter((t) => !labels.has(t))).toEqual([]);
  });

  it("belong to one card each, and never repeat a card's label", () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    const labelSet = new Map([...labels].map(([t, l]) => [l.toLowerCase(), t]));
    for (const [tag, type] of all) {
      if (tag !== tag.toLowerCase()) clashes.push(`${tag}: write tags in lower case`);
      if (seen.has(tag)) clashes.push(`${tag}: ${seen.get(tag)} and ${type}`);
      seen.set(tag, type);
      if (labelSet.has(tag)) clashes.push(`${tag}: the label of ${labelSet.get(tag)}`);
    }
    expect(clashes).toEqual([]);
  });

  // A formula or Excel name already ranks as a name, on a row that shows it ("SORT → List Sort"); a tag would bury that row.
  it("are never a formula or Excel name", () => {
    const names = new Set([
      ...Object.keys(FUNCTION_ARITY), ...Object.keys(LEGACY_ALIASES), ...packFormulaNames(),
      ...Object.values(NODE_EXCEL).flat().map((e) => e.excel),
    ].map((n) => n.toUpperCase()));
    expect(all.filter(([tag]) => names.has(tag.replace(/\s+/g, "").toUpperCase())).map(([tag, type]) => `${tag} (${type})`)).toEqual([]);
  });

  it.each(all)("%s lists %s first", (tag, type) => {
    const first = searchLeaves(leaves, tag)[0];
    expect(first && cardOf(first), `first: ${first?.label}`).toBe(type);
  });
});
