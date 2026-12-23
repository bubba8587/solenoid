#!/usr/bin/env node
// Scaffolds a node: writes the component file (a makeNodeComponent call) and prints the class, registry
// and catalog snippets to paste by hand, since where they land is a judgment call.
//   node scripts/new-node.mjs <PascalName> [--template element|list|reduce] [--kind math|list|logic|...]

import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
const name = args.find((a) => !a.startsWith("--"));
const flag = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const template = flag("template", "element");
const kind = flag("kind", "math");

if (!name || !/^[A-Z][A-Za-z0-9]*$/.test(name)) {
  console.error("Provide a PascalCase node name, e.g. `node scripts/new-node.mjs Square`");
  process.exit(1);
}

const Klass = `${name}Node`;
const Comp = `${name}Component`;
const upper = name.toUpperCase();
/** The card's name as words: MovingAverage is "Moving Average". */
const label = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2");

const cachedField = template === "list" ? "cachedList" : "cachedResult";

const componentSrc = `import type { ${Klass} } from "../nodeClasses";
import { makeNodeComponent } from "./standardNode";

export const ${Comp} = makeNodeComponent<${Klass}>((n) => n.${cachedField});
`;

const compPath = join(root, "src", "graph", "components", `${name}Node.tsx`);
if (existsSync(compPath)) {
  console.error(`Refusing to overwrite existing ${compPath}`);
  process.exit(1);
}
mkdirSync(dirname(compPath), { recursive: true });
writeFileSync(compPath, componentSrc);

const SOCKETS = {
  element: { field: "cachedResult", type: "number | (number | null)[] | null", input: ["x", "numListIn", "X"], output: "numListOut" },
  list: { field: "cachedList", type: "(number | null)[] | null", input: ["list", "listIn", "List"], output: "listOut" },
  reduce: { field: "cachedResult", type: "number | null", input: ["list", "listIn", "List"], output: "numOut" },
};
const t = SOCKETS[template] ?? SOCKETS.element;
const [inKey, inFn, inLabel] = t.input;
const snake = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

const classSrc = `export class ${Klass} extends GraphNode {
  static socketDocs: Record<string, string> = {
    // One plain sentence, only for a socket its label doesn't explain.
  };

  label: string;
  ${template === "element" ? "literals: Record<string, number> = {};\n  " : ""}${t.field}: ${t.type} | SolError = null;
  width = 180;
  height = 140;

  constructor(init?: { label?: string }) {
    super("${name}");
    this.label = init?.label ?? "${label}";
    this.addInput("${inKey}", ${inFn}("${inLabel}"));
    this.addOutput("result", ${t.output}("Result"));
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { result: ${t.type} | SolError } {
    return nodeOnCore(this, inputs) as { result: ${t.type} | SolError };
  }
}`;

const rustSrc = `// in the family's run(): "${Klass}" => ${snake}(c),

fn ${snake}(c: &mut Call) -> Answer {
    // A card for a formula function runs that function, so the two can't disagree.
    let v = function_value("${upper}", &[("${inKey}", c.read("${inKey}"))]);
    c.show("${t.field}", v.clone());
    Ok(vec![("result".into(), Cv::from(v))])
}`;

const accent = kind === "math" ? "" : `, accent: NODE_KIND_ACCENTS.${kind}`;

console.log(`
✓ Wrote src/graph/components/${name}Node.tsx

Now wire it up (paste points):

1) src/graph/nodes/<domain>.ts: the class, which holds sockets and saved fields and computes nothing.

${classSrc}

   (nodeClasses.ts already re-exports each domain file, so no change needed there.)

1b) crates/solenoid-core/src/nodes/<family>.rs: the body.

${rustSrc}

   Then "${Klass}" in nodes::DIRECT (nodes/mod.rs, sorted), and a row in EMPTY (nodes/fields.rs) for each field that can
   be empty. tree/specs/computation/node-bodies.md and the add-node skill say how a body reads a setting, a table or an error.

2) src/graph/nodes/kind.ts: add the instanceof branch in nodeKindOf():

   if (node instanceof ${Klass}) return "${kind}";

   (Skip this step if kind is "math", that's the fallback.)

3) src/graph/components/index.ts: add one barrel line:

   export { ${Comp} } from "./${name}Node";

4) src/graph/nodeRegistry.ts: the registry row (two edits in this one file):

   import { ${Klass} } from "./nodeClasses";      // add to the nodeClasses import block
   import { ${Comp} } from "./components";       // add to the components import block

   // in NODE_COMPONENTS:
   [${Klass}, comp(${Comp})],

5) src/graph/nodeCatalog.ts: the Add-menu catalog entry (pick a category):

   { type: "${name.toLowerCase()}", added: NEXT_RELEASE, label: "${label}", description: "TODO"${accent}, create: () => new ${Klass}() },

6) src/graph/nodeExcel.ts: IF this node is an Excel function, declare it (this is
   the ONLY place; EXCEL_TO_CATALOG / CATALOG_TO_EXCEL and the Function Reference
   all derive from it). Omit for a Solenoid-native node.

   "${name.toLowerCase()}": [{ excel: "${upper}", syntax: "=${upper}(…)" }],
   //   add parity: false + note: "…" if it differs from Excel.

   (A pack node declares this inline as \`excel: [...]\` on its catalog entry
   instead. The dev catalog validator warns if metadata points at a missing node.)

Then: tests at tests/graph/nodes/<domain>.test.ts, and the add-node skill's Verify list.
`);
