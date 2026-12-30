// [[C26]] opArgDistinct
// The values each card's settings take, read off the TypeScript types: a class field typed as a union of text
// literals (`how: JoinHow`, `dir: "asc" | "desc"`) can hold only those, so the validator refuses anything else and the
// AI grounding lists them. Writes src/graph/settingChoices.json. Beside it, src/graph/settingShapes.json: how each setting
// that holds a list or an object is built, read off the constructor's types, since a person sets those in a popup and an
// agent has only the text.
//   node scripts/setting-choices.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = path.resolve(import.meta.dirname, "..");
const ENTRY = path.join(ROOT, "src/graph/nodeClasses.ts");
export const OUT = path.join(ROOT, "src/graph/settingChoices.json");
const SHAPES_OUT = path.join(ROOT, "src/graph/settingShapes.json");

let _read;
function classes() {
  if (_read) return _read;
  const cfg = ts.readConfigFile(path.join(ROOT, "tsconfig.json"), ts.sys.readFile).config;
  const { options } = ts.convertCompilerOptionsFromJson({ ...cfg.compilerOptions, noEmit: true }, ROOT);
  const program = ts.createProgram([ENTRY], options);
  const checker = program.getTypeChecker();
  const entry = checker.getSymbolAtLocation(program.getSourceFile(ENTRY));
  const list = checker.getExportsOfModule(entry).flatMap((exported) => {
    const sym = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    return sym.valueDeclaration && ts.isClassDeclaration(sym.valueDeclaration) ? [{ sym, decl: sym.valueDeclaration }] : [];
  });
  return (_read = { checker, list });
}

/** Saved another way: a row list the loader works out, a composite's insides, and typed inputs, which are `lit:` and `str:`. */
const NOT_SHAPED = new Set(["valueKeys", "internal", "literals", "stringLiterals", "literalKinds"]);
const DEEP = 4;

/** A type as the JSON that fills it: `{row: string, column: string}[]`. */
function shapeText(checker, type, at, depth = 0) {
  const inner = (t) => shapeText(checker, t, at, depth + 1);
  if (type.isUnion()) {
    const parts = type.types.filter((t) => !(t.flags & ts.TypeFlags.Undefined));
    if (parts.length > 12) return parts.every((t) => t.isStringLiteral()) ? "word" : "value";
    const said = [...new Set(parts.map(inner))].sort();
    return said.includes("true") && said.includes("false") ? [...said.filter((t) => t !== "true" && t !== "false"), "boolean"].join(" | ") : said.join(" | ");
  }
  if (type.isStringLiteral()) return JSON.stringify(type.value);
  if (!(type.flags & ts.TypeFlags.Object)) return type.flags & ts.TypeFlags.Unknown ? "value" : checker.typeToString(type);
  if (depth > DEEP) return "…";
  const args = () => checker.getTypeArguments(type);
  if (checker.isTupleType(type)) {
    const names = type.target.labeledElementDeclarations ?? [];
    return `[${args().map((t, i) => { const n = names[i]?.name?.text; return n ? `${n}: ${inner(t)}` : inner(t); }).join(", ")}]`;
  }
  if (checker.isArrayType(type)) { const t = inner(args()[0]); return t.includes(" | ") && !/^[[{]/.test(t) ? `(${t})[]` : `${t}[]`; }
  const index = type.getStringIndexType();
  if (index) return `{<name>: ${inner(index)}}`;
  return `{${checker.getPropertiesOfType(type).map((p) => `${p.name}${p.flags & ts.SymbolFlags.Optional ? "?" : ""}: ${inner(checker.getTypeOfSymbolAtLocation(p, at))}`).join(", ")}}`;
}

/** `{ ClassName: { field: shape } }` for every setting a class's `init` takes that is a list or an object. */
export function settingShapes() {
  const { checker, list } = classes();
  const out = {};
  for (const { sym, decl } of list) {
    const made = checker.getTypeOfSymbolAtLocation(sym, decl).getConstructSignatures()[0]?.parameters[0];
    if (!made || made.name !== "init" || sym.name === "PlaceholderNode") continue;
    const fields = {};
    for (const p of checker.getPropertiesOfType(checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(made, decl)))) {
      const type = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(p, decl));
      const held = (t) => (t.flags & ts.TypeFlags.Object) !== 0;
      if (NOT_SHAPED.has(p.name) || !(held(type) || (type.isUnion() && type.types.some(held)))) continue;
      fields[p.name] = shapeText(checker, type, decl);
    }
    if (Object.keys(fields).length) out[sym.name] = Object.fromEntries(Object.entries(fields).sort(([a], [b]) => a.localeCompare(b)));
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

/** `{ ClassName: { field: [values…] } }` for every class `nodeClasses.ts` exports, fields and classes sorted. */
export function settingChoices() {
  const { checker, list } = classes();
  const out = {};
  for (const { sym } of list) {
    const fields = {};
    for (const prop of checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(sym))) {
      const at = prop.valueDeclaration;
      if (!at || !ts.isPropertyDeclaration(at) || at.modifiers?.some((m) => m.kind === ts.SyntaxKind.PrivateKeyword || m.kind === ts.SyntaxKind.StaticKeyword)) continue;
      const type = checker.getTypeOfSymbolAtLocation(prop, at);
      const parts = type.isUnion() ? type.types : [type];
      // Every member a text literal, and more than one of them: a free-text field or a lone literal is no choice.
      if (parts.length < 2 || !parts.every((p) => p.isStringLiteral())) continue;
      // Sorted: the checker's own order follows which file it read first.
      fields[prop.name] = parts.map((p) => p.value).sort();
    }
    if (Object.keys(fields).length) out[sym.name] = Object.fromEntries(Object.entries(fields).sort(([a], [b]) => a.localeCompare(b)));
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

export const render = (choices) => JSON.stringify(choices, null, 1) + "\n";

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  for (const [out, text] of [[OUT, render(settingChoices())], [SHAPES_OUT, render(settingShapes())]]) {
    const name = path.relative(ROOT, out);
    if (!process.argv.includes("--check")) { writeFileSync(out, text); console.log(`wrote ${name}`); }
    else if (readFileSync(out, "utf8") !== text) { console.error(`${name} is stale: run node scripts/setting-choices.mjs`); process.exit(1); }
  }
}
