// [[B13]] aiInScope

import { literalFieldOf, type LiteralFieldHost } from "./literalFields";
import { GraphNode } from "./graphModel";
import { buildCatalog } from "./catalogUtils";
import type { CatalogEntry, NodeCatalogEntry, CatalogCategory } from "./AddNodeMenu";
import { SolenoidSocket, SOCKET_TYPE_LABELS, elementFamilyOf, latticeRank, type SocketDataType } from "./sockets";
import { frameHintFor } from "./frameHint";
import { INIT_FIELD_ORDER, INIT_EXTRA_FIELD_ORDER, extractInit } from "./nodeInit";
import { NODE_OPS } from "./nodeOps";
import { opVocabByCtor } from "./opVocab";
import settingChoices from "./settingChoices.json";
import settingShapes from "./settingShapes.json";
import type { FilterOp } from "./frameOps";
import type { FrameColType } from "./frame";

// A Record over the union, so tsc keeps the condition-row op list complete.
const FILTER_OP_DOC: Record<FilterOp, string> = {
  gt: "greater than", gte: "at least", lt: "less than", lte: "at most",
  eq: "equals", neq: "not equal",
  contains: "contains", startsWith: "starts with", endsWith: "ends with",
  isblank: "is blank (no value field)", notblank: "not blank (no value field)",
  iserror: "has error (no value field)", noterror: "no error (no value field)",
  listContains: "list contains", listContainsAny: "list contains any", listContainsAll: "list contains all",
  listEmpty: "list is empty (no value field)",
};
const FRAME_COL_TYPES: Record<FrameColType, true> = { number: true, string: true, date: true, logical: true };


function sig(record: Record<string, unknown> | undefined, markMulti: boolean): string {
  const parts: string[] = [];
  for (const [k, port] of Object.entries(record ?? {})) {
    if (!port || typeof port !== "object") continue;
    const p = port as { socket?: unknown; multipleConnections?: unknown };
    const t = p.socket instanceof SolenoidSocket ? p.socket.dataType : "?";
    parts.push(`${k}:${t}${markMulti && p.multipleConnections === true ? "*" : ""}`);
  }
  return parts.join(", ");
}

interface ClassInfo {
  ctorName: string;
  path: string[];
  variants: Array<{ leaf: NodeCatalogEntry; op: string | null; inputs: string; outputs: string }>;
  litKeys: string[];
  strKeys: string[];
  litOpen: boolean;
  strOpen: boolean;
  initKeys: string[];
  /** Each table input's example columns, in the order the card reads them. */
  tables: string[];
  hidden: boolean;
}

/** `needs: Location, Item, Quantity (number)`: a table input's columns off its example preview, text left unsaid. */
function tableColumns(inst: GraphNode): string[] {
  return Object.keys(inst.inputs).flatMap((key) => {
    const hint = frameHintFor(inst, key);
    if (!hint) return [];
    return [`${key}: ${hint.columns.map((c) => (c.type === "string" ? c.name : `${c.name} (${c.type})`)).join(", ")}`];
  });
}

/** What a setting a card builds holds, since a fresh card's is empty and shows none. */
const SHAPES: Record<string, string> = {
  controlList: "a list of `{id, kind, style, column, label, multi, picked, query, from, to}`: `kind` `filter` (narrows `data` by `column`) or `pick` (a choice: its options wired into `options{id}`, the one chosen out of `pick{id}`); `style` `pills` | `dropdown` | `search` | `range`; `picked` the values chosen, `query` a search's text, `from`/`to` a range's ends (a date as its serial)",
  limitList: "a list of `{of, measure, by, where, is, sign, limit, limitColumn}`: `sign` `le` | `ge` | `eq` | `lt` | `gt` | `ne` | `semi`",
  board: "a tree of groups: the board is `{dir:\"col\", items}`; an item is a box `{box}` (`box` the input it draws) or a group `{dir, snap, items}` laying its items side by side (`row`) or stacked (`col`), `snap` true when they share edges (a snapped row's items one height, a snapped column's one width). An item may carry `w` (in a row, its width as a weight; in a loose column, its share of the width) and `h` (its height in px): `{\"dir\":\"col\",\"items\":[{\"dir\":\"row\",\"snap\":true,\"items\":[{\"box\":\"Sales\",\"w\":2},{\"dir\":\"col\",\"snap\":true,\"items\":[{\"box\":\"Total\"},{\"box\":\"Count\"}]}]}]}`. Each box is an input of its own name, once on the board",
  boxColors: "a box's tint by its name, a palette color: `{\"Sales\":\"teal\"}`",
  boxViews: "`{\"Sales\":\"cards\"}` shows that box's table as cards",
  boxStyles: "a box's look by its name: `{\"Total\":{\"label\":false,\"frame\":false,\"align\":\"left\"}}` hides its label, drops its frame and sets a lone value left; each part may be left out",
};

/** What a structured setting's shape (`settingShapes.json`) can't say: what its names and keys are. By `Class.field` or `field`. */
const SHAPE_NOTES: Record<string, string> = {
  "CategorizeNode.assigned": "each category with the items in it: `[[\"Food\",[\"Whole Foods\",\"Costco\"]],[\"Fuel\",[\"Shell\"]]]`. An item is written as its text (a number as its digits, a date as its serial number). Name the same categories in `str:categories=\"Food, Fuel\"` or wire them, or their items come out unsorted",
  "EditFrameNode.cellEdits": "each cell changed by hand: `row` is what the row holds in the `key` columns, joined by ` · ` (its number from 1 with no key), `value` the text typed",
  "PivotNode.calcPlace": "where each calculated field sits, by its id: the value it comes before, null after them all, false for off the pivot",
  "PivotNode.colSort": "`name` is the field or value sorted by, or a calculated field's id", "PivotNode.rowSort": "`name` is the field or value sorted by, or a calculated field's id",
  "PivotNode.filterExclude": "by field, the values left out", "PivotNode.funcs": "by value column, its own aggregation, a word `agg` takes",
  "PivotNode.detailFields": "columns the Pivot view lists under each row group", "PivotNode.pivotView": "how the popup draws it, no part of its answer",
  "SlicerNode.selectedValues": "the values kept; none keeps every row",
  "PresentationNode.steps": "`nodeIds` are the names of the cards each step shows",
  "CompositeNode.scenarios": "`overrides` holds a value by input port id", "CompositeNode.dataTableValues": "the values to try, by input port id",
  ...Object.fromEntries(["regionMarks", "regionLabels", "regionValues"].map((k) => [`ConditionalRegionsNode.${k}`, "by region, under the key the card gives it: read a graph where the person has marked some"])),
  "FilterFrameNode.condConfig": "by condition row, see the guide", "FilterNode.condConfig": "by condition row, see the guide", "SumIfsNode.condConfig": "by condition row, see the guide",
  "ComputedColumnNode.bindings": "a formula variable and the column it reads, where their names differ",
  "CableSwitchNode.selectedKeys": "the input rows switched on, such as `v0`",
  "FrameInputNode.lambdaKeys": "the inputs its formula columns read a function from, such as `fn1`",
  members: "the names of the cards in the group", columnTypes: "by column name, how the column is read", fieldTypes: "by property name, its type",
  keyOrder: "by sort key row, from \"0\"", sideVars: "the formula's variables that come in by cable; naming one in a cable is enough",
  varRequired: "variables that must be filled", varUnits: "by variable name", varDescriptions: "by variable name",
};

export function buildGroundingSpec(): string {
  const classes = new Map<string, ClassInfo>();
  const order: string[] = [];

  function visit(entries: CatalogEntry[], path: string[]): void {
    for (const e of entries) {
      if (e.type === "category") {
        visit((e as CatalogCategory).children, [...path, (e as CatalogCategory).label]);
      } else if (e.type === "pair") {
        visit((e as { children: CatalogEntry[] }).children, path);
      } else {
        const leaf = e as NodeCatalogEntry;
        let inst: GraphNode;
        try {
          inst = leaf.create() as GraphNode;
        } catch {
          continue;
        }
        const anyInst = inst as unknown as Record<string, unknown>;
        const ctorName = inst.constructor.name;
        let info = classes.get(ctorName);
        if (!info) {
          // A default instance names exactly the fields the class persists; width and height are geometry, not authoring.
          const roundTrip = Object.keys(extractInit(inst)).filter((k) => k !== "width" && k !== "height");
          // What a card builds (Controls' controlList, a Dashboard's board) saves only once it holds something, so a
          // fresh card's snapshot leaves it out: name it all the same, since it is how the card is configured.
          for (const k of INIT_EXTRA_FIELD_ORDER) if ((Array.isArray(anyInst[k]) || (k in SHAPES && k in anyInst)) && !roundTrip.includes(k)) roundTrip.push(k);
          const hasLits = typeof anyInst.literals === "object" && anyInst.literals !== null;
          const hasStrs = typeof anyInst.stringLiterals === "object" && anyInst.stringLiterals !== null;
          const lits = hasLits ? Object.keys(anyInst.literals as object) : [];
          const strs = hasStrs ? Object.keys(anyInst.stringLiterals as object) : [];
          // A map born empty on a card that grows rows takes each row's key as well as the ones found below.
          const grows = typeof anyInst.addValueInput === "function" || typeof anyInst.addValuePair === "function";
          const [litsBorn, strsBorn] = [lits.length, strs.length];
          // An input whose field starts empty is in neither map yet (GROUPBY's `keys`), so each input is asked which
          // field it shows, as the canvas and the loader ask.
          for (const k of Object.keys((anyInst.inputs as object) ?? {})) {
            const field = literalFieldOf(inst as unknown as LiteralFieldHost, k);
            if (hasLits && (field === "number" || field === "logical") && !lits.includes(k)) lits.push(k);
            if (hasStrs && (field === "text" || field === "csv" || field === "keyed") && !strs.includes(k)) strs.push(k);
          }
          info = {
            ctorName,
            path,
            variants: [],
            litKeys: lits,
            strKeys: strs,
            litOpen: hasLits && (lits.length === 0 || (grows && litsBorn === 0)),
            strOpen: hasStrs && (strs.length === 0 || (grows && strsBorn === 0)),
            initKeys: roundTrip.filter((k) => !lits.includes(k) && !strs.includes(k)),
            tables: tableColumns(inst),
            hidden: leaf.hidden === true,
          };
          classes.set(ctorName, info);
          order.push(ctorName);
        }
        info.hidden = info.hidden && leaf.hidden === true;
        info.variants.push({
          leaf,
          op: typeof anyInst.op === "string" ? (anyInst.op as string) : null,
          inputs: sig(anyInst.inputs as Record<string, unknown> | undefined, true),
          outputs: sig(anyInst.outputs as Record<string, unknown> | undefined, false),
        });
      }
    }
  }

  visit(buildCatalog(false), []);

  const opsByCtor = new Map<string, Array<{ op: string; label: string }>>();
  for (const decl of NODE_OPS) {
    if (decl.ops) opsByCtor.set(decl.ctor.name, decl.ops.map((o) => ({ op: o.op, label: o.label })));
  }

  const out: string[] = [];
  const w = (s = "") => out.push(s);

  w(`# Solenoid graph authoring — grounding spec`);
  w();
  w(`GENERATED by \`npm run ai-grounding\` from \`nodeCatalog.ts\` and the live node`);
  w(`classes — regenerate rather than edit. This is the vocabulary for reading and`);
  w(`writing a Solenoid document's text form.`);
  w();
  w(`## The text form`);
  w();
  w(`One node per line, dependency (topological) order, then a \`---\` line, then one`);
  w(`JSON "sidecar" block carrying everything that isn't logic (positions, standoffs,`);
  w(`pins, comments, the save version \`v\`). Node line grammar:`);
  w();
  w("```");
  w(`Name: Type key=<JSON value> lit:key=<JSON number> str:key=<JSON string> input<-Other.output`);
  w("```");
  w();
  w(`- \`Name\` — unique per document, \`[A-Za-z_][A-Za-z0-9_]*\`. Connections address it.`);
  w(`- \`Type\` — a node CLASS name from the inventory below (e.g. \`FilterNode\`).`);
  w(`- \`key=…\` — an init field (construction config, e.g. \`op="npv"\`). Values are JSON-encoded.`);
  w(`- \`lit:key=…\` / \`str:key=…\` — an inline value typed into an input row instead of wiring it;`);
  w(`  only classes listing "inline:" below accept them, on the keys listed.`);
  w(`- \`input<-Source.output\` — an incoming cable, named by the source node and its output key.`);
  w(`- A key that isn't a plain name (a Dashboard box called \`Net cost\`) is written in quotes: \`"Net cost"<-Kpi.chart\`.`);
  w(`- Fields are split on spaces, so a JSON value has none outside its strings: \`controlList=[{"id":0,"kind":"filter"}]\`.`);
  w(`- Positions are optional (the sidecar's \`positions\` map; omitted nodes land at 0,0 —`);
  w(`  the app's Tidy can lay a generated graph out).`);
  w();
  w(`Example:`);
  w();
  w("```");
  w(`Price: ValueInputNode label="Price" value="25"`);
  w(`Qty: ValueInputNode label="Qty" value="4"`);
  w(`Total: ArithmeticNode op="mul" a<-Price.value b<-Qty.value`);
  w(`Show: DisplayNode in<-Total.result`);
  w(`---`);
  w(`{ "v": 2, "positions": { "Price": { "x": 0, "y": 0 } } }`);
  w("```");
  w();
  w(`Validate before applying or running: \`npm run validate-graph <file>\`;`);
  w(`run headlessly: \`npm run run-graph <file>\`, which prints every card's outputs as plain JSON`);
  w(`(\`--out Name\` only that card's, \`--set Name=value\` types into an input card first).`);
  w();
  w(`## Socket types`);
  w();
  w(`Cables are typed. An output can feed an input when the lattice allows it:`);
  w(`values flow UP in dimensionality (scalar → list → matrix; a list enters a 2-D`);
  w(`input as one ROW) and never narrow back down (reshape explicitly instead);`);
  w(`element families (number / text / date / complex / boolean) never auto-cross —`);
  w(`a Cast node converts, and the sole built-in bridge is boolean↔number. \`frame\``);
  w(`(named typed columns) and \`cube\` are their own families with their own verbs.`);
  w(`Wildcards: \`any\` = untyped scalar, \`anylist\`/\`anytable\` = untyped 1-D/2-D,`);
  w(`\`trueany\` adopts anything. A \`*\` after an input below marks a multi-cable input.`);
  w();
  w(`| type | meaning | family | rank |`);
  w(`|---|---|---|---|`);
  for (const [t, label] of Object.entries(SOCKET_TYPE_LABELS)) {
    const fam = elementFamilyOf(t as SocketDataType) ?? "—";
    const rank = latticeRank(t as SocketDataType);
    w(`| \`${t}\` | ${label} | ${fam} | ${rank ?? "—"} |`);
  }
  w();
  w(`## Init-field whitelist`);
  w();
  w(`Only these keys ever persist as \`key=\` init fields; each class's own "init:"`);
  w(`line below names the ones it actually reads (\`op\` selects a variant, \`label\``);
  w(`titles the card, etc.):`);
  w();
  w("```");
  w([...INIT_FIELD_ORDER, ...INIT_EXTRA_FIELD_ORDER].join(" "));
  w("```");
  w();
  w(`## Structured init payloads`);
  w();
  w(`A few init fields carry a structured value (JSON-encoded like every init value —`);
  w(`inside a text-form line that means an escaped JSON string):`);
  w();
  w(`- \`frameText\` (FrameInputNode) — the table's data: a JSON array of columns,`);
  w(`  each \`{"name": string, "type": ${Object.keys(FRAME_COL_TYPES).map((t) => `"${t}"`).join("|")}, "values": [...]}\`.`);
  w(`  Values may be \`null\` (a missing cell); date cells are "YYYY-MM-DD" strings.`);
  w(`- \`condConfig\` (Frame Filter / List Filter / SUMIFS) — per condition-row config,`);
  w(`  keyed by row index as a STRING: \`{"0": {"op": "gt"}, "1": {"op": "contains", "matchCase": true}}\`.`);
  w(`  Row 0's column/value are the \`column0\`/\`value0\` sockets (inline via \`str:\`), row 1's`);
  w(`  are \`column1\`/\`value1\`, and so on. A row left out tests \`eq\`. Ops: ${Object.entries(FILTER_OP_DOC).map(([op, d]) => `\`${op}\` (${d})`).join(", ")}.`);
  w(`- \`keyOrder\` (List Sort) — each sort key's direction, keyed by row index as a STRING:`);
  w(`  \`{"0": "desc"}\`; row 0 is the \`key0\` socket. \`byCol\` (List Sort, UNIQUE) sorts or dedupes columns.`);
  w(`- Row inputs like \`v0\`, \`value1\` on list-building nodes take comma-separated`);
  w(`  values per row (\`str:v0="1, 2, 3"\`); every row concatenates into one list.`);
  w(`- A card with addable rows (\`v0\`, \`v1\`…; \`column0\`/\`value0\`, \`column1\`/\`value1\`…) has a row`);
  w(`  as soon as the line names it, in a cable, an inline value or a per-row setting; \`valueKeys\` is the`);
  w(`  saved list of those rows and can be left out.`);
  w();
  w(`## Blanks`);
  w();
  w(`A blank is a missing value: an empty cell, or a card with nothing to give. It isn't 0, "" or an error.`);
  w();
  w(`- Row by row it carries through. Arithmetic, \`&\`, comparisons, NOT and most functions of a blank are blank, and so is an IF`);
  w(`  whose test is blank. IFERROR leaves it, since it is no error. Handle it first: \`IF(ISBLANK(@Paid), 0, @Paid)\`.`);
  w(`- What gathers values skips it: SUM, AVERAGE, COUNT, COUNTA, MIN, MAX, CONCAT, TEXTJOIN, AND and OR go by the rest.`);
  w(`  COUNTBLANK counts them, ROWS counts every row.`);
  w(`- In tables, a filter's comparison never keeps a blank, "not equal" included: use its \`isblank\` and \`notblank\` ops. COUNTIF`);
  w(`  and its kind do count a blank for \`<>\`, as Excel does. Sort puts blanks last either way, and GROUPBY gives them a group.`);
  w(`- Zero-length text is a value, not a blank: a formula can make it (\`LEFT("abc", 0)\`), its LEN is 0 and ISBLANK of it is`);
  w(`  FALSE. An empty cell typed into a table is blank.`);
  w(`- In answers, \`null\` is a blank and \`""\` is zero-length text.`);
  w();
  w(`## Node classes`);
  w();
  w(`\`Type\` tokens for the text form. "inline:" lists the input keys that accept`);
  w(`\`lit:\`/\`str:\` values. Where one class hosts several ops, each variant line is`);
  w(`\`op="…" — label\`; sockets are shown per variant only when they differ.`);
  w(`"table" is an example of the columns a table input takes. Keep them in that order (most cards read`);
  w(`them by position), and keep the headers shown unless one of the card's settings names its columns.`);

  let lastTop = "";
  for (const ctorName of order) {
    const info = classes.get(ctorName)!;
    if (info.hidden) continue;
    const top = info.path[0] ?? "Docs & Files";
    if (top !== lastTop) {
      w();
      w(`### ${top}`);
      lastTop = top;
    }
    const first = info.variants[0];
    const allSameSockets = info.variants.every((v) => v.inputs === first.inputs && v.outputs === first.outputs);
    w();
    // A class hosting a few cards names them all, so a search by a card's name finds it (Keep Columns lives on
    // PickColumnsNode); a family of many lists them below instead.
    const names = info.variants.length <= 4 ? [...new Set(info.variants.map((v) => v.leaf.label))].join(" · ") : "";
    w(`#### \`${ctorName}\`${names ? ` — ${names}` : ""}`);
    if (first.leaf.description) w(first.leaf.description);
    if (allSameSockets) {
      w(`- in: ${first.inputs || "—"}`);
      w(`- out: ${first.outputs || "—"}`);
    }
    for (const t of info.tables) w(`- table ${t}`);
    if (info.initKeys.length > 0) w(`- init: ${info.initKeys.join(", ")}`);
    // Beside the fields a fresh card saves, those it saves once a person has filled them in from a popup.
    const shapes = (settingShapes as Record<string, Record<string, string>>)[ctorName] ?? {};
    for (const k of new Set([...info.initKeys, ...Object.keys(shapes)])) {
      if (SHAPES[k]) { w(`- ${k}: ${SHAPES[k]}`); continue; }
      const note = SHAPE_NOTES[`${ctorName}.${k}`] ?? SHAPE_NOTES[k];
      if (shapes[k]) w(`- ${k}: \`${shapes[k]}\`${note ? `, ${note}` : ""}`);
    }
    // The settings that take one of a fixed set of words; `op` and an aggregator are listed with their labels below.
    const choices = (settingChoices as Record<string, Record<string, string[]>>)[ctorName] ?? {};
    for (const k of info.initKeys) {
      if (choices[k] && k !== "op" && !(k === "agg" && opVocabByCtor().has(ctorName))) w(`- ${k}: ${choices[k].map((v) => `\`${v}\``).join(" | ")}`);
    }
    const inline: string[] = [];
    const keysOf = (keys: string[], open: boolean) => [...keys, ...(open ? ["(input-row keys)"] : [])].join(", ");
    if (info.litKeys.length > 0 || info.litOpen) inline.push(`lit: ${keysOf(info.litKeys, info.litOpen)}`);
    if (info.strKeys.length > 0 || info.strOpen) inline.push(`str: ${keysOf(info.strKeys, info.strOpen)}`);
    if (inline.length > 0) w(`- inline: ${inline.join(" · ")}`);
    // The field the vocabulary is typed into: `op`, or `agg` where the aggregator is an argument ([[C26]] opArgDistinct).
    const vocabField = info.initKeys.includes("op") || !info.initKeys.includes("agg") ? "ops" : "agg";
    const registryOps = opsByCtor.get(ctorName);
    if (registryOps && allSameSockets) {
      w(`- ${vocabField}: ${registryOps.map((o) => `\`${o.op}\` (${o.label})`).join(", ")}`);
    } else if (info.variants.length > 1) {
      for (const v of info.variants) {
        const opPart = v.op !== null ? `op=${JSON.stringify(v.op)} — ` : "";
        const sockets = allSameSockets ? "" : ` (in: ${v.inputs || "—"} → out: ${v.outputs || "—"})`;
        w(`- ${opPart}${v.leaf.label}${sockets}`);
      }
    } else {
      const vocab = opVocabByCtor().get(ctorName);
      if (vocab && vocab.size >= 2) {
        w(`- ${vocabField}: ${[...vocab].map(([op, label]) => `\`${op}\` (${label})`).join(", ")}`);
      }
    }
    const hidden = info.variants.flatMap((v) => v.leaf.hiddenOps ?? []);
    const listed = new Set(info.variants.map((v) => v.op));
    for (const h of hidden.filter((h, i, a) => !listed.has(h.op) && a.findIndex((x) => x.op === h.op) === i)) {
      w(`- op=${JSON.stringify(h.op)} — ${h.label}`);
    }
  }
  w();

  return out.join("\n");
}


let _spec: string | null = null;

/** Built once per session: the system prompt must stay byte-identical across requests or the provider's prompt cache misses. */
export function groundingSpec(): string {
  if (_spec === null) _spec = buildGroundingSpec();
  return _spec;
}
