// [[A1]] visualGraphCalculator, [[components#The design system]]
import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { uiStrings, attrStrings, collectCopyRecords, type Unit } from "../../src/graph/copyCorpus";
import { NODE_EXCEL, EXCEL_GAP } from "../../src/graph/nodeExcel";
import { FLAT_CATALOG } from "../../src/graph/catalogUtils";

// Machine-checks the objective UI copy rules in DESIGN.md §7 (Voice & copy):
// American spelling, no em dashes, no gesture/widget/wiring narration, and
// third-person node descriptions. Scope is shipped UI text only (`docs/` and
// source comments are not linted). The corpus collector lives in copyCorpus.ts,
// shared with scripts/copy-inventory.ts.

/** `where` narrows a rule to the surface it governs. Most rules apply
 *  everywhere; the register rule governs only the first sentence of a node
 *  description, while long-form help can instruct on non-obvious bindings. */
type Rule = { id: string; why: string; re: RegExp; where?: (u: Unit) => boolean };

/** A plain, default-button mouse gesture (left-click, double-click, left-drag,
 *  click, drag, hover, tap, scroll, pinch, swipe). Non-default buttons
 *  (right-click, middle-click) and modified gestures (Shift-drag) stay
 *  documentable because nothing on screen reveals them. */
const GESTURE =
  "(?:(?:double|left)-click|left-drag|" +
  "(?<![-\\w])(?:click|drag|hover|tap|scroll|pinch|swipe)\\b)(?!-)";

/** Rules that hold in any genre of shipped copy, including seed documents. */
const GENRE_FREE = new Set(["british-spelling", "widget-narration", "em-dash"]);

const RULES: Rule[] = [
  {
    id: "gesture-narration",
    why: "DESIGN.md §7 — do not narrate unmodified mouse gestures; name what the control does (remove the gesture, keep the verb)",
    // Flags a plain gesture used as an instruction (head of clause, or followed
    // by "to <verb>"). Modified gestures (Shift-drag, right-click) and nouns or
    // descriptive gerunds ("a drag that won't drop", "Dragging a cable…") pass.
    re: new RegExp(
      "(?:^|[:;,]\\s*|\\*\\*|\\b(?:then|and|or)\\s+)" + GESTURE + "|" + GESTURE + "\\s+to\\s+\\w",
      "i",
    ),
    // An option's label is a name ("Hover fill", the palette slot), never an instruction.
    where: (u) => !u.src.endsWith(".opt-label"),
  },
  {
    id: "imperative-opener",
    why: "DESIGN.md §7 — node descriptions use third-person declarative, matching Excel's function reference",
    // Only verbs that never open a noun phrase in this catalog. Sum, Sample,
    // List, Rank, Set, Clean, Yield, Point, and Report stay absent because they
    // open real noun phrases ("Sum of squares", "Sample variance (n−1)").
    re: /^(?:Draw|Paint|Pull|Append|Convert|Split|Join|Sort|Remove|Keep|Wrap|Parse|Load|Write|Extract|Generate|Reverse|Repeat|Replace|Expand|Reshape|Apply|Define|Show|Plot|Stack|Flip|Nest|Rename|Select|Filter|Order|Score|Test|Group|Read|Scale|Build|Take|Fill|Look|Count|Pick|Combine|Return|Match|Give|Enter|Round|Compute|Solve|Simulate|Import|Export|Insert|Merge|Trim|Normalize|Interpolate)\b/,
    where: (u) => u.src.endsWith(".desc") && u.opener,
  },
  {
    id: "wire-instruction",
    why: "DESIGN.md §7 — descriptions and tooltips do not explain wiring or restate the universal wire-or-type affordance",
    re: /^Wire\b|\bwire (?:a|an)\b|\b(?:wire|type) (?:a |an |it |them |one |the )?[^.;]{0,28}\bor (?:set|type|wire)\b|\bor set (?:it|them) inline\b/i,
    // Node surfaces only; long-form help explains mechanisms by worked example.
    where: (u) => !u.src.startsWith("help/"),
  },
  {
    id: "british-spelling",
    why: "DESIGN.md §7 — shipped copy is American English: color, gray, center, behavior, labeled, meter",
    // Explicit allowlist of -ise stems (native American -ise words like
    // advertise, comprise, revise, exercise, surprise are excluded).
    // `analys` keeps e/ed/ing because "analyses" is the American plural of "analysis".
    re: /\b(?:colours?|coloured|colouring|centres?|centred|greys?|greyed|behaviours?|neighbours?|neighbouring|labelled|labelling|cancelled|modelling|travelling|catalogue|dialogue|licence|defence|(?:kilo|centi|milli)?metres?|(?:kilo|centi|milli|deci)?litres?|programme|favourite|fulfil|artefact|ageing|judgement|acknowledgement|storey|aluminium|sulphur|analys(?:e|ed|ing)|(?:normalis|organis|customis|initialis|summaris|categoris|recognis|minimis|maximis|optimis|utilis|emphasis|prioritis|penalis|practis|hypothesis)(?:e[sd]?|ing))\b/i,
  },
  {
    id: "widget-narration",
    why: "DESIGN.md §7 — state the effect instead of naming the control widget (dropdown, checkbox, toggle)",
    re: /\b(?:with|from|via|using)\s+the\s+(?:dropdown|checkbox|button|toggle|slider|menu|picker|selector|field|box)\b|\b(?:dropdown|checkbox|button|toggle)\s+(?:lets|allows|selects|sets)\b/i,
  },
  {
    id: "em-dash",
    why: "DESIGN.md §7 — no em dashes in shipped strings; use a period, colon, or restructure",
    re: /—/,
  },
];

describe("UI copy", () => {
  it("has a non-trivial corpus to check", () => {
    const units = uiStrings();
    expect(units.length).toBeGreaterThan(1000);
    expect(units.some((u) => u.src.startsWith("help/"))).toBe(true);
    expect(units.some((u) => u.src.startsWith("catalog:"))).toBe(true);
    expect(units.some((u) => u.src.startsWith("seed/"))).toBe(true);
    expect(units.some((u) => u.src.endsWith(".tooltip"))).toBe(true);
  });

  it("the attribute collector sees every literal shape", () => {
    const texts = (line: string) => attrStrings(line).map((s) => s.text);
    expect(
      texts('title={!open ? "Document" : isReport ? "Doc. Click to open." : "Doc. Click to go."}'),
    ).toEqual(["Document", "Doc. Click to open.", "Doc. Click to go."]);
    expect(texts('title={locked ? `${LOCK_TITLE} Click to view.` : "Click to edit"}')).toEqual([
      "Click to edit",
      "Click to view.",
    ]);
    expect(texts("aria-label={`Unpin ${label}`}")).toEqual(["Unpin"]);
    expect(texts("placeholder={`Input ${index + 1}`}")).toEqual(["Input"]);
    expect(texts('title="Real tip" aria-label="Named"')).toEqual(["Real tip", "Named"]);
    expect(texts("title={`${rows}×${cols} grid`}")).toEqual(["grid"]);
    expect(texts('className={"solenoid-chip"} onClick={() => act("not copy")}')).toEqual([]);
    expect(texts('title={ok ? "Tip text" : undefined} onClick={() => act("not copy")}')).toEqual(["Tip text"]);
  });

  it("no shipped string breaks a machine-checkable voice rule", () => {
    const offenders = uiStrings().flatMap((u) =>
      RULES.filter((r) => (r.where?.(u) ?? true) && (!u.src.startsWith("seed/") || GENRE_FREE.has(r.id)) && r.re.test(u.text)).map((r) => `${u.src} [${r.id}] ${u.text}`),
    );
    expect(offenders).toEqual([]);
  });

  it("no catalog or op-meta description uses an em dash (DESIGN.md §7)", () => {
    const descKinds = new Set(["catalog-desc", "tsx-opt-desc"]);
    const emDash: string[] = [];
    for (const r of collectCopyRecords()) {
      if (!descKinds.has(r.kind)) continue;
      if (r.text.includes("—")) emDash.push(`${r.id}: ${r.text}`);
    }
    expect(emDash, 'DESIGN.md §7 "no em dashes" — use a period, colon, or restructure').toEqual([]);
  });

  it("no socketDoc or Excel note uses an em dash (DESIGN.md §7)", () => {
    const strings: { where: string; text: string }[] = [];
    for (const [type, rows] of Object.entries(NODE_EXCEL)) {
      for (const r of rows) if (r.note) strings.push({ where: `nodeExcel:${type}`, text: r.note });
    }
    for (const r of EXCEL_GAP) if (r.note) strings.push({ where: `excelGap:${r.excel}`, text: r.note });
    const seenClass = new Set<string>();
    for (const leaf of FLAT_CATALOG.values()) {
      let inst: { constructor: { name: string; socketDocs?: Record<string, string> } };
      try { inst = leaf.create() as typeof inst; } catch { continue; }
      const cls = inst?.constructor?.name;
      const docs = inst?.constructor?.socketDocs;
      if (!cls || !docs || seenClass.has(cls)) continue;
      seenClass.add(cls);
      for (const [k, v] of Object.entries(docs)) if (typeof v === "string") strings.push({ where: `socketDocs:${cls}.${k}`, text: v });
    }
    const emDash = strings.filter((s) => s.text.includes("—")).map((s) => `${s.where}: ${s.text}`);
    expect(emDash, 'DESIGN.md §7 "no em dashes" in socketDocs / Excel notes').toEqual([]);
  });

  it("every rule still fires on the string it was written for", () => {
    const specimens: Record<string, string[]> = {
      "widget-narration": ["diagonal 1s, rest 0s — or blanks (nulls) via the toggle."],
      "british-spelling": [
        "A colour in RGB or HSV.",
        "the grey sockets",
        "Centre of the torus.",
        "a NEGATIVE weight penalises a lower-is-better criterion",
        "Convert turns miles into kilometres.",
        "normalising each column",
        "Two-tailed hypothesised test.",
      ],
      "imperative-opener": ["Round to nearest integer. Excel: ROUND(x,0).", "Sort ascending or descending."],
      "wire-instruction": [
        "Wire a 2-column frame (Date, Value); duplicate days sum.",
        "Type a comma-separated list or wire one.",
        "Wire the From and To bases or set them inline.",
        "A flow diagram: wire a 3-column frame (From, To, Value).",
      ],
      "em-dash": ["the whole app comes with you — toolbar, minimap, zoom"],
      "gesture-narration": [
        "Hover any dot for its name.",
        "- **Double-click a Cube cell** to drill into its nested table.",
        "Click the chip to edit in a grid.",
        "Drag a slider to set a value;",
        "Drag a handle in a square to set two values at once.",
        "Draw a dataset by hand: click a small plane to drop points, drag to move them.",
        "Draw a response curve: drag control points on a strip and a smooth spline through them is sampled into a list.",
        "Paint a matrix by hand: left-drag fills cells with the Brush value.",
        "Filter a Frame like an Excel slicer: pick a column, then click its values to keep matching rows.",
        "Drag its header to move them together;",
        "A free-floating markdown note with a title and body; drag it anywhere, tint it.",
        "An interactive SVG: attach a local .svg or paste a URL, then click a shape or layer to output its name.",
      ],
    };
    for (const rule of RULES) {
      const set = specimens[rule.id];
      expect(set?.length, `no specimen for rule "${rule.id}"`).toBeTruthy();
      for (const s of set) {
        expect(rule.re.test(s), `rule "${rule.id}" no longer fires on: ${s}`).toBe(true);
      }
    }
  });

  // The counterexamples: strings that a sloppier version of each rule would
  // flag. They are all shipped copy, and all correct.
  it("does not flag legitimate copy", () => {
    const keep = [
      // Modified gestures and non-default buttons: unguessable bindings, so they
      // are documentation. Nothing on screen suggests right-click erases a cell.
      "Shift-drag on empty canvas draws a free-form lasso, and its winding direction sets the rule.",
      "**Shift-drag** a node to lock its motion to one axis.",
      "A container: drop it around nodes, or select them and press Ctrl+G.",
      "Paintable matrix, any brush value (right-click erases to blank).",
      "Outputs the points as parallel X and Y lists; right-click deletes one.",
      // Noun phrases that merely OPEN with a word that can also be a verb.
      "Sum of two complex numbers.",
      "Sample standard deviation (n−1).",
      "Set operations on two lists: union, intersection, difference.",
      "List of N random numbers between Min and Max.",
      "Clean price per $100 face for a coupon bond (30/360 basis).",
      "Rank; ties share the highest position.",
      // A config location genuinely cannot be guessed from the node itself.
      "Set the vault in Settings ▸ Obsidian.",
      // Names a DIFFERENT node to use instead — disambiguation, not an
      // upstream suggestion. The definite article is what separates them.
      "To filter a TABLE's rows, wire the table into Frame Filter (its columns arrive as Col1, Col2…).",
      "A vault-relative subfolder; arm it, then press Run.",
      // The gesture word as a noun or a descriptive gerund, not an instruction.
      "A drag that won't drop has exactly three causes: the canvas is locked; it's a self-loop; or the types don't connect.",
      "The drag guard refuses silently, but wiring through the connection dialog names the reason.",
      "Dragging a cable into empty canvas opens the Add menu filtered to nodes that will actually connect.",
      "**Touch select** lassos with a finger, and **Insert ▸ Connection** wires two sockets by picking them from lists instead of dragging.",
      "- **Edits commit on Enter or click-away, never on each keystroke**, the way a spreadsheet cell does.",
      "Cables always draw at full curved fidelity. The app never straightens or hides them mid-drag to buy frames.",
      // Correct American words a sloppier -ise widening would flag: -ise is
      // native in these, "analyses" is the plural of analysis, "emphasis" is
      // the noun, "kilometers"/"parameters" merely contain letters near miss.
      "Advertised rates comprise the surprise revision; exercise care.",
      "Sensitivity analyses run in one pass.",
      "The emphasis stays on the data.",
      "A marathon reads 42.2 kilometers; parameters are unchanged.",
      "Practice files stay green.",
    ];
    for (const text of keep) {
      const hit = RULES.find((r) => r.re.test(text));
      expect(hit?.id, `false positive on: ${text}`).toBeUndefined();
    }
  });
});

describe("messages built in code follow section 7 too", () => {
  // The copy corpus reads catalog and component strings; an error message or a hint is assembled in code, so it is swept here.
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);
  it("no error message, formula hint or thrown message holds an em dash", () => {
    const offenders: string[] = [];
    for (const f of files(path.resolve(__dirname, "../../src"))) {
      fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
        if (/^\s*\/\//.test(line) || !line.includes("\u2014")) return;
        if (/(solError|unitError|new Error)\(|message:|return "[^"]*\u2014/.test(line) && !/"\u2014"/.test(line) && !/Duplicate formula registration/.test(line)) {
          offenders.push(`${path.relative(process.cwd(), f)}:${i + 1}`);
        }
      });
    }
    expect(offenders, "section 7 \"no em dashes\" in messages built in code").toEqual([]);
  });
});
