// [[C79]] packActivationIsPresentation, [[vault-read#Which notes are read]]
// Every pack ships an example seed, offered in the seed menus while the pack is on. A pack's seed shows that pack, and
// nothing from another pack, which may be off.
import { describe, it, expect, afterEach } from "vitest";
import { BUILTIN_PACKS, packsStore } from "../../src/graph/packs";
import { SEEDS, seedGroups } from "../../src/graph/seeds";
import { formulaHomes } from "../../src/graph/formulaCards";
import { packMarksOf } from "./packContent";

type Saved = { group?: string; nodes: { id: string; type: string; init?: Record<string, unknown> }[] };
const packs = import.meta.glob("../../src/graph/seedGraphs/packs/*.json", { eager: true, import: "default" }) as Record<string, Saved>;
const idOf = (path: string) => path.replace(/^.*\//, "").replace(/\.json$/, "");
const marksIn = (g: Saved) => g.nodes.flatMap((n) => packMarksOf(n).map((m) => `${n.id}: ${m}`));

describe("pack seeds", () => {
  it("every pack names a seed in seedGraphs/packs/, and every file there is a pack's", () => {
    const files = new Set(Object.keys(packs).map(idOf));
    expect(BUILTIN_PACKS.filter((p) => !files.has(p.seed)).map((p) => `${p.id} → ${p.seed}`)).toEqual([]);
    expect([...files].filter((id) => !BUILTIN_PACKS.some((p) => p.seed === id))).toEqual([]);
  });

  for (const pack of BUILTIN_PACKS) {
    const g = Object.entries(packs).find(([path]) => idOf(path) === pack.seed)?.[1];
    if (!g) continue;
    it(`${pack.seed} shows its pack, at least three of its cards or functions, and no other pack`, () => {
      const marks = marksIn(g);
      const own = new Set(marks.filter((m) => m.includes(` ${pack.id}: `)).map((m) => m.replace(/^[^:]*: /, "")));
      const allowed = new Set([pack.id, ...(pack.dependsOn ?? [])]);
      // A core card several packs claim (Physics Constant) is this pack's too when it claims it.
      const foreign = marks.filter((m) => !allowed.has(m.split(": ")[1]) && !own.has(m.replace(/^[^:]*: /, "").replace(/^[^:]*: /, `${pack.id}: `)));
      expect(own.size, [...own].join(", ")).toBeGreaterThanOrEqual(3);
      expect(foreign).toEqual([]);
      expect(g.group).toBe("Packs");
    });

    it(`${pack.seed} uses the pack's own cards, never a formula calling a function that has one`, () => {
      const calls = (expr: unknown, name: string) => typeof expr === "string" && new RegExp(`\\b${name.replace(/\./g, "\\.")}\\s*\\(`, "i").test(expr);
      const types = new Set((pack.nodes ?? []).map((p) => p.entry.type));
      const carded = (pack.formulas ?? []).map((f) => f.name).filter((name) => types.has(formulaHomes().get(name)?.type ?? ""));
      const typed = g.nodes.filter((n) => !n.init?.locked && carded.some((name) => calls(n.init?.expr, name)));
      expect(typed.map((n) => `${n.id}: ${String(n.init?.expr)}`)).toEqual([]);
    });
  }
});

describe("pack cards", () => {
  // A function's card is a direct card running it: a formula card whose whole text is one function call shows nothing.
  // Ordinal Suffix is the one left (docs/backlog.md § Cards that only call a function).
  it("no formula card is only a call to a function", () => {
    const bare = BUILTIN_PACKS.flatMap((p) => p.nodes ?? []).filter(({ entry }) => {
      const expr = (entry.create() as { expr?: unknown }).expr;
      return typeof expr === "string" && /^[A-Z][A-Z0-9.]*\(\s*(\w+\s*(,\s*\w+\s*)*)?\)$/i.test(expr.trim());
    });
    expect(bare.map((n) => n.entry.type)).toEqual(["ts-ordinal"]);
  });
});

describe("the seed menus", () => {
  const was = new Map(BUILTIN_PACKS.map((p) => [p.id, packsStore.isActive(p.id)]));
  afterEach(() => { for (const [id, on] of was) packsStore.setActive(id, on); });
  it("offer a pack's seed while the pack is on, under Packs, and not while it is off", () => {
    const pack = BUILTIN_PACKS.find((p) => p.id === "chemistry")!;
    packsStore.setActive(pack.id, true);
    expect(seedGroups().find((g) => g.head === "Packs")?.ids).toContain(pack.seed);
    packsStore.setActive(pack.id, false);
    expect(seedGroups().find((g) => g.head === "Packs")?.ids ?? []).not.toContain(pack.seed);
    expect(pack.seed in SEEDS).toBe(true);
  });
});
