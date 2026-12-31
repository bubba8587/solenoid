// [[A1]] visualGraphCalculator, [[B13]] aiInScope, [[mcp-server]]
// What an AI app is answered: a formula's typed values, which files a run reads, the functions it can find, and whether
// what its guide says of blanks is so.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cardGuide, findCards, readCards } from "../../src/graph/agent/cards";
import { formulaGraph, plainValue, runGraph, type AppSide } from "../../src/graph/agent/runGraph";
import { unitNote } from "../../src/graph/agent/runNotes";
import { docMetaStore } from "../../src/graph/docMetaStore";
import { formulaFunctionNames } from "../../src/graph/excelFunctions";
import { hardIssues, validateText } from "../../src/graph/graphValidate";
import { forgetAllNodes } from "../../src/graph/nodeStoreRegistry";
import { holdAllScripts } from "../../src/graph/scriptGate";
import { settingsStore } from "../../src/graph/settingsStore";
import { readTextForm } from "../../src/graph/textForm";

type Saved = Parameters<typeof runGraph>[0];
const graph = (cards: string): Saved => {
  const text = `${cards}\n---\n{"v":2}\n`;
  expect(hardIssues(validateText(text).issues), cards).toEqual([]);
  return readTextForm(text) as unknown as Saved;
};
const formula = async (f: string, set: Record<string, unknown> = {}) => {
  const out = await runGraph(formulaGraph(f, Object.fromEntries(Object.entries(set).map(([k, v]) => [k, JSON.stringify(v)]))));
  return plainValue((out.formula as { result: unknown }).result);
};

// A run leaves its document's trust and its cards' states behind it.
afterEach(() => { docMetaStore.setDocMeta(null); holdAllScripts(false); forgetAllNodes(); });

describe("a formula's typed list and grid", () => {
  const HARD = ["a\nc", "Dallas, TX", 'say "hi"'];
  it("keep each text whole, its commas, quotes and line breaks included", async () => {
    expect(await formula("x", { x: HARD })).toEqual(HARD);
    expect(await formula("LEN(x)", { x: HARD })).toEqual([3, 10, 8]);
    const grid = [[HARD[0], HARD[1]], [HARD[2], "b"], ['""', "c,"]];
    expect(await formula("x", { x: grid })).toEqual(grid);
    expect(await formula("LEN(x)", { x: grid })).toEqual([[3, 10], [8, 1], [2, 2]]);
    expect(await formula("SUM(x)", { x: [[1, 2], [3, 4.5]] })).toBe(10.5);
  });
});

// [[mcp-server#What a run can reach]]
describe("the files a run in the app reads", () => {
  const CARDS = 'F: LocalFileNode fileName="expenses.csv"\nV: VaultFolderNode';
  beforeEach(() => { settingsStore.set("csvFolder", "/mine/data"); settingsStore.set("obsidianVault", "/mine/vault"); });
  const run = async (app: AppSide) => {
    const notes: string[] = [];
    const out = plainValue(await runGraph(graph(CARDS), { app, untrusted: true, byName: true, note: (n) => { notes.push(n); } })) as { F: { frame: { vendor: string }[] | null }; V: { cube: unknown[] | null } };
    return { rows: out.F.frame, vault: out.V.cube, notes: notes.join("\n") };
  };

  it("are never the demo vault's for a folder that is set and not allowed, and the note says so", async () => {
    const { rows, vault, notes } = await run({ held: { data: true, vault: true }, demo: true });
    expect([rows, vault]).toEqual([null, null]);
    expect(notes).toMatch(/^Not run: F \(the person hasn't allowed Claude to read the data folder[^)]*\), V \(the person hasn't allowed Claude to read the Obsidian vault/);
    // One of the two held holds that one alone.
    const half = await run({ held: { data: true }, demo: true });
    expect([half.rows, (half.vault ?? []).length > 0]).toEqual([null, true]);
  });

  it("with no folder set are the demo vault's, only where the app reads it", async () => {
    const on = await run({ held: {}, demo: true });
    expect(on.rows?.map((r) => r.vendor)).toContain("Rivera Contracting");
    expect([(on.vault ?? []).length > 0, on.notes]).toEqual([true, ""]);
    const off = await run({ held: {}, demo: false });
    expect([off.rows, off.vault]).toEqual([null, null]);
    expect(off.notes).toMatch(/^Failed to load: F \(.+\), V \(/);
    expect(off.notes).not.toContain("hasn't allowed");
  });

  it("a card with its data on screen is named as working there, and only such a card", async () => {
    const { notes } = await run({ held: { data: true, vault: true }, demo: false, onScreen: ["F", "Elsewhere"] });
    expect(notes).toContain("On the person's own screen F has its data and works");
    expect((await run({ held: { data: true, vault: true }, demo: false })).notes).not.toContain("own screen F");
  });
});

// [[mcp-server#What the model is told, and when]]
describe("the formula functions", () => {
  it("are each in the guide by name", () => {
    const index = cardGuide().split("## Formula functions")[1];
    const listed = new Set([...index.matchAll(/^- [^:]+: (.+)$/gm)].flatMap((m) => m[1].split(", ")));
    expect(formulaFunctionNames().length).toBeGreaterThan(400);
    expect(formulaFunctionNames().filter((n) => !listed.has(n))).toEqual([]);
  });

  it("are found by name and by what they do, with their arguments", () => {
    expect(findCards("isblank")).toMatch(/In a formula:\n(.*\n)*.*ISBLANK\(value\)/);
    expect(findCards("count distinct")).toMatch(/In a formula:\n(.*\n)*.*COUNTDISTINCT\(array\)/);
    for (const word of ["ISBLANK", " isblank ", "ISBLANK(x)"]) expect(readCards([word]), word).toEqual({ found: true, text: expect.stringContaining("In a formula:\nISBLANK(value)") });
    expect(readCards(["NOSUCHFN"]).found).toBe(false);
  });

  it("a pack's functions and cards are found with the rest", () => {
    expect(readCards(["ISIN"]).text).toMatch(/In a formula:\nISIN\(values, set\): For each item.*COUNTIF\(set, value\) > 0/);
    expect(findCards("membership")).toContain("IsInNode");
  });
});

// `buildGroundingSpec` § Blanks: each claim, on a value, a blank and `""` typed. Text is read in the table's own
// formulas, since Get Column hands a blank text cell on as zero-length text (docs/needs-author.md).
describe("what the guide says of blanks", () => {
  const TABLE = 'F: FrameInputNode frameText="K,Paid,T\\na,5,x\\nb,,\\nc,7,\\"\\"\\nd,5,y"';
  const answer = async (cards: string): Promise<Record<string, unknown>> => plainValue((await runGraph(graph(`${TABLE}\n${cards}`), { byName: true })).A) as Record<string, unknown>;
  /** A formula of the table's rows. */
  const byRow = async (f: string) => ((await answer(`A: ComputedColumnNode frame<-F.frame expr=${JSON.stringify(f)} str:name="Z"`)).frame as { Z: unknown }[]).map((r) => r.Z);
  /** A formula of the Paid column, 5, a blank, 7 and 5, as a list. */
  const ofList = async (f: string) => (await answer(`P: GetColumnNode frame<-F.frame str:name="Paid"\nA: ExpressionNode expr=${JSON.stringify(f)} p<-P.values`)).result;
  const rows = async (cards: string, out = "frame") => ((await answer(cards))[out] as { K: string }[]).map((r) => r.K).join("");

  it("the guide still makes these claims", () => {
    const said = cardGuide().split("## Blanks")[1].split("\n## ")[0].replace(/\s+/g, " ");
    for (const claim of [
      "Row by row it carries through. Arithmetic, `&`, comparisons, NOT and most functions of a blank are blank, and so is an IF whose test is blank. IFERROR leaves it",
      "What gathers values skips it: SUM, AVERAGE, COUNT, COUNTA, MIN, MAX, CONCAT, TEXTJOIN, AND and OR go by the rest. COUNTBLANK counts them, ROWS counts every row.",
      'a filter\'s comparison never keeps a blank, "not equal" included', "COUNTIF and its kind do count a blank for `<>`", "Sort puts blanks last either way, and GROUPBY gives them a group",
      "Zero-length text is a value, not a blank", "its LEN is 0 and ISBLANK of it is FALSE. An empty cell typed into a table is blank.",
    ]) expect(said).toContain(claim);
  });

  it("carries through row by row; IF(ISBLANK()) handles it", async () => {
    const want: Record<string, unknown[]> = {
      "@Paid+1": [6, null, 8, 6], '@Paid&"z"': ["5z", null, "7z", "5z"], "@Paid>5": [false, null, true, false], "@Paid<>5": [false, null, true, false],
      "NOT(@Paid)": [false, null, false, false], "ROUND(@Paid,0)": [5, null, 7, 5], "UPPER(@T)": ["X", null, null, "Y"], 'IF(@Paid>5,"hi","lo")': ["lo", null, "hi", "lo"],
      "IFERROR(@Paid,0)": [5, null, 7, 5], "IF(ISBLANK(@Paid),0,@Paid)": [5, 0, 7, 5],
    };
    for (const [f, cells] of Object.entries(want)) expect(await byRow(f), f).toEqual(cells);
  });

  it("is skipped by what gathers values, and counted by COUNTBLANK, ROWS and COUNTIF's <>", async () => {
    const want: Record<string, unknown> = {
      "SUM(p)": 17, "AVERAGE(p)": 17 / 3, "COUNT(p)": 3, "COUNTA(p)": 3, "MIN(p)": 5, "MAX(p)": 7, "CONCAT(p)": "575", 'TEXTJOIN("-",TRUE,p)': "5-7-5",
      "AND(p)": true, "OR(p>6)": true, "AND(p>5)": false, "COUNTBLANK(p)": 1, "ROWS(TRANSPOSE(p))": 4, 'COUNTIF(p,"<>5")': 2,
    };
    for (const [f, v] of Object.entries(want)) expect(await ofList(f), f).toEqual(v);
    expect(await byRow("COUNTBLANK([T])+10*ROWS([T])")).toEqual([42, 42, 42, 42]);
  });

  it("no comparison of a filter keeps it, Sort puts it last, GROUPBY gives it a group", async () => {
    const filter = (op: string, value?: string) => `A: FilterFrameNode frame<-F.frame condConfig={"0":{"op":"${op}"}} str:column0="Paid"${value ? ` str:value0="${value}"` : ""}`;
    for (const [op, value, kept] of [["neq", "5", "c"], ["eq", "5", "ad"], ["lt", "100", "acd"], ["isblank", undefined, "b"], ["notblank", undefined, "acd"]] as const) expect(await rows(filter(op, value)), op).toBe(kept);
    expect(await rows(filter("neq", "5"), "dropped")).toBe("abd");
    for (const [dir, order] of [["asc", "adcb"], ["desc", "cadb"]]) expect(await rows(`A: SortFrameNode frame<-F.frame dir="${dir}" str:column="Paid"`), dir).toBe(order);
    expect((await answer('A: GroupByFrameNode frame<-F.frame str:keys="T" str:column="Paid" agg="sum"')).frame).toEqual([{ T: "x", Paid: 5 }, { T: null, Paid: 7 }, { T: "y", Paid: 5 }]);
  });

  it("an empty cell typed into a table is blank, quoted or not; zero-length text a formula makes is a value", async () => {
    expect(await byRow("ISBLANK(@T)")).toEqual([false, true, true, false]);
    expect(await byRow("LEN(@T)")).toEqual([1, null, null, 1]);
    expect(await byRow("LEFT(@K,0)")).toEqual(["", "", "", ""]);
    expect(await byRow("ISBLANK(LEFT(@K,0))")).toEqual([false, false, false, false]);
    expect([await formula('LEFT("abc",0)'), await formula('LEN(LEFT("abc",0))'), await formula('ISBLANK(LEFT("abc",0))')]).toEqual(["", 0, false]);
  });
});

describe("what a run prints", () => {
  const TWO = 'T: FrameInputNode frameText="K,N\\na,1\\nb,5"\nF: FilterFrameNode str:column0="N" str:value0="3" condConfig={"0":{"op":"gt"}} frame<-T.frame';
  it("is one output of a card where that is asked, both where both are", async () => {
    const run = async (...out: string[]) => plainValue(await runGraph(graph(TWO), { byName: true, out }));
    expect(await run("F.frame")).toEqual({ F: { frame: [{ K: "b", N: 5 }] } });
    expect(await run("F.dropped", "f.Frame")).toEqual({ F: { frame: [{ K: "b", N: 5 }], dropped: [{ K: "a", N: 1 }] } });
    expect(await run("F.frame", "F")).toEqual(await run("F"));
    await expect(run("F.rows")).rejects.toThrow('F has no output "rows". Its outputs: frame, dropped');
  });

  const points = async (cards: string, out?: string[]) => { const said: string[] = []; await runGraph(graph(cards), { byName: true, out, points: (l) => { said.push(l); } }); return said; };
  it("points out rows a filter dropped for holding an error, and only those", async () => {
    const cards = 'T: FrameInputNode frameText="[{\\"name\\":\\"K\\",\\"type\\":\\"string\\",\\"values\\":[\\"a\\",\\"b\\",\\"c\\"]},{\\"name\\":\\"N\\",\\"type\\":\\"number\\",\\"values\\":[0,1,2]}]"\nC: ComputedColumnNode str:name="Limit" expr="4 / @N" frame<-T.frame\nF: FilterFrameNode str:column0="Limit" str:value0="3" condConfig={"0":{"op":"gt"}} frame<-C.frame';
    expect(await points(cards)).toEqual([expect.stringMatching(/^F dropped 1 row because Limit is an error there \(#DIV\/0!/)]);
    expect(await points(cards, ["C"])).toEqual([]);
    expect(await points(TWO)).toEqual([]);
  });

  it("points out left rows a Join repeats, by key", async () => {
    const cards = (right: string) => `L: FrameInputNode frameText="Town,Site\\nWaco,1\\nBryan,2"\nR: FrameInputNode frameText="Town,Base\\n${right}"\nJ: JoinNode str:leftKey="Town" left<-L.frame right<-R.frame`;
    expect(await points(cards("Waco,x\\nWaco,y\\nBryan,z"))).toEqual([expect.stringMatching(/^J repeats 1 left row: .*Waco matches 2/)]);
    expect(await points(cards("Waco,x\\nBryan,z"))).toEqual([]);
  });

  it("points out a list typed as one quoted item", async () => {
    const list = (text: string) => `S: ListInputNode dataType="string" valueKeys=["v0"] str:v0=${JSON.stringify(text)}`;
    expect(await points(list('"S0, S3, S6"'))).toEqual([expect.stringContaining("For 3 items, leave the quotes out")]);
    for (const fine of ["S0, S3, S6", '"Paris, Texas"']) expect(await points(list(fine)), fine).toEqual([]);
  });

  it("says a card is still updating on the person's screen, not that it can't run", async () => {
    const said: string[] = [];
    const g = graph('T: FrameInputNode frameText="Place,Lat,Lon\\nWaco,31.55,-97.15"\nR: RoadRoutesNode from<-T.frame to<-T.frame');
    await runGraph(g, { untrusted: true, byName: true, note: (l) => said.push(l), app: { held: {}, demo: false, updating: { R: "Routing 3 of 8" } } });
    expect(said).toEqual([expect.stringMatching(/^Still updating on the person's screen: R \(Routing 3 of 8\)\..*ask again shortly/)]);
  });

  it("a LAMBDA with no arguments left uncalled is told how to be called", async () => {
    const T = JSON.stringify(JSON.stringify([{ name: "X", type: "number", values: [1, null] }, { name: "Y", type: "number", expr: "IF(ISBLANK(@X), λ1, @X)" }]));
    const out = await runGraph(graph(`M: LambdaNode params="" expr="9"\nF: FrameInputNode frameText=${T} lambdaKeys=["fn1"] fn1<-M.result`), { byName: true });
    expect(((out.F as { frame: { columns: { values: unknown[] }[] } }).frame.columns[1].values)).toEqual([1, expect.objectContaining({ code: "#VALUE!", message: expect.stringContaining("λ1()") })]);
  });

  it("names the units its table rows leave out", () => {
    const columns = [{ name: "Leg", type: "string", values: ["a"] }, { name: "Drive", type: "number", values: [3], unit: { dim: { length: 1 }, display: "mi" } }];
    expect(unitNote({ T: { frame: { __frame: true, columns } }, N: { result: 3 } })).toBe("Units of the columns:\nT.frame: Drive in mi");
    expect(unitNote({ N: { result: 3 } })).toBe("");
  });
});
