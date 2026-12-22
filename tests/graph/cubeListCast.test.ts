// [[C10]] socketLattice, [[frame-model#The Cube value]], [[value-semantics#The kinds]]
import { it, expect } from "vitest";
import { GraphEditor } from "../../src/graph/graphEditor";
import { GraphConnection, GraphNode } from "../../src/graph/graphModel";
import { DataflowEngine } from "../../src/graph/dataflowEngine";
import type { Schemes } from "../../src/graph/schemes";
import { ListIndexNode } from "../../src/graph/nodes/list";
import { CubeInputNode } from "../../src/graph/nodes/cube";
import { CastNode } from "../../src/graph/nodes/cast";
import { recordsToCube, type CubeValue } from "../../src/graph/frame";
const connect = (e: GraphEditor<Schemes>, a: GraphNode, ao: string, b: GraphNode, bi: string) => e.addConnection(new GraphConnection(a, ao, b, bi) as Schemes["Connection"]);
async function indexed(cubeText: string) {
  const editor = new GraphEditor<Schemes>();
  const engine = new DataflowEngine<Schemes>(); editor.use(engine);
  const cube = new CubeInputNode({ cubeText });
  const idx = new ListIndexNode(); idx.literals.index = 1; idx.literals.column = 2;
  const cast = new CastNode({ op: "number" });
  for (const n of [cube, idx, cast]) await editor.addNode(n);
  await connect(editor, cube, "cube", idx, "list");
  await connect(editor, idx, "result", cast, "value");
  const result = async (n: GraphNode) => (await engine.fetch(n.id) as { result: unknown }).result;
  return { item: await result(idx), cast: await result(cast) };
}

it("a Cube list of two kinds is #TYPE!, never guessed at", async () => {
  expect((await indexed('[{"a":"x","l":[5,7,"seven"]}]')).item).toMatchObject({ code: "#TYPE!", message: expect.stringContaining("numbers beside text") });
  const cells = (rows: Record<string, unknown>[]) => [recordsToCube(rows), (new CubeInputNode({ cubeText: JSON.stringify(rows) }).data({}) as { cube: CubeValue }).cube].map((c) => c.columns[0].cells);
  for (const got of cells([{ l: [1, null, 2] }, { l: [[1, 2], [3, true]] }, { l: ["a", "1"] }, { l: [] }, { l: null }])) {
    expect(got).toEqual([[1, null, 2], expect.objectContaining({ code: "#TYPE!" }), ["a", "1"], [], null]);
  }
});

it("every item written as one kind, or a type on the column, reads as that kind", async () => {
  const quoted = await indexed('[{"a":"x","l":["5","7","seven"]}]');
  expect(quoted.item).toEqual(["5", "7", "seven"]);
  expect(quoted.cast).toEqual([5, 7, expect.objectContaining({ code: "#VALUE!" })]);
  const typed = '{"columns":[{"name":"a"},{"name":"l","type":"string"}],"rows":[{"a":"x","l":[5,7,"seven"]}]}';
  expect((await indexed(typed)).item).toEqual(["5", "7", "seven"]);
});
