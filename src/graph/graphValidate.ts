// [[A1]] visualGraphCalculator, [[save-format#A save loses nothing quietly]]

import type { SavedGraph, SavedNode, SavedConnection } from "./persistence";
import { readTextForm, parseNodeLine } from "./textForm";
import { ctorRegistry } from "./nodeCtorRegistry";
import { opVocabByCtor, vocabFieldOf } from "./opVocab";
import settingChoices from "./settingChoices.json";
import settingShapes from "./settingShapes.json";
import { extractInit, INIT_FIELD_ORDER, INIT_EXTRA_FIELD_ORDER } from "./nodeInit";
import { NAME_RE } from "./nodeNaming";
import { literalFieldOf, restoreLiterals, type LiteralFieldHost } from "./literalFields";
import {
  canConnect, SolenoidSocket, elementFamilyOf, latticeRank,
  type SocketDataType,
} from "./sockets";
import { CURRENT_SAVE_VERSION } from "./persistenceCore";
import { readCalcPlaces, readPivotSort } from "./pivotConfig";
import type { CompositeSavedNode } from "./nodes/composite";

/** Checked below by what each one names. */
const PIVOT_CHECKED: ReadonlySet<string> = new Set(["rowSort", "colSort", "calcPlace"]);

export interface GraphIssue {
  line: number | null;
  node: string | null;
  message: string;
  severity?: "warning";
}


function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[n];
}

function nearest(key: string, candidates: Iterable<string>): string {
  const budget = Math.max(2, Math.ceil(key.length / 4));
  const lower = key.toLowerCase();
  const scored: Array<{ c: string; d: number }> = [];
  for (const c of candidates) {
    const d = levenshtein(lower, c.toLowerCase());
    if (d <= budget) scored.push({ c, d });
  }
  scored.sort((a, b) => a.d - b.d);
  const best = scored.slice(0, 2).map((s) => `\`${s.c}\``);
  return best.length > 0 ? ` — nearest: ${best.join(", ")}` : "";
}

/** A class name's words, without the closing "Node": `GroupByFrameNode` is group, by, frame. */
const typeWords = (name: string): string[] =>
  name.split(/(?=[A-Z])/).map((w) => w.toLowerCase()).filter((w) => w !== "" && w !== "node");

/** The nearest class names to a guessed one: first the classes that hold every word of the guess in any order
 *  (`FrameFilterNode` is `FilterFrameNode`, `ValueInput` is `ValueInputNode`, `GroupByNode` is `GroupByFrameNode`),
 *  the ones with the fewest words to spare first, then the nearest spellings. */
function nearestType(key: string, types: Iterable<string>): string {
  const all = [...types];
  const want = typeWords(key);
  const byWords = want.length === 0 ? [] : all
    .map((c) => ({ c, words: typeWords(c) }))
    .filter(({ words }) => want.every((w) => words.includes(w)))
    .sort((a, b) => a.words.length - b.words.length)
    .map(({ c }) => c);
  if (byWords.length === 0) return nearest(key, all);
  return ` — nearest: ${byWords.slice(0, 2).map((c) => `\`${c}\``).join(", ")}`;
}

function keyList(keys: string[]): string {
  const shown = keys.slice(0, 10);
  return shown.join(", ") + (keys.length > shown.length ? ", …" : "");
}


interface PortMap { [key: string]: { dataType: SocketDataType | null; multiple: boolean } }

function portsOf(record: Record<string, unknown> | undefined): PortMap {
  const out: PortMap = {};
  for (const [k, port] of Object.entries(record ?? {})) {
    if (!port || typeof port !== "object") continue;
    const p = port as { socket?: unknown; multipleConnections?: unknown };
    const dataType = p.socket instanceof SolenoidSocket ? p.socket.dataType : null;
    out[k] = { dataType, multiple: p.multipleConnections === true };
  }
  return out;
}

function refusalReason(outT: SocketDataType, inT: SocketDataType): string {
  const of = elementFamilyOf(outT), inf = elementFamilyOf(inT);
  if (of && inf && of !== inf) {
    return `element families never auto-cross — insert a Cast node (the sole bridge is logical↔number)`;
  }
  const or = latticeRank(outT), ir = latticeRank(inT);
  if (or !== null && ir !== null && or > ir) {
    return `a wider value never narrows into a smaller input — reshape explicitly (Get Column / a list op) first`;
  }
  if ((outT === "frame" || outT === "cube") && inT !== "frame" && inT !== "cube") {
    return `a whole table never enters a value input: pull one column out with a GetColumnNode (out: a list), or aggregate it first`;
  }
  return `the socket lattice refuses it (canConnect)`;
}


/** Where a card with no fixed inputs gets them, for a cable to one it lacks. */
const INPUTS_FROM: Record<string, string> = {
  DashboardNode: 'Its inputs are the boxes in its board: add {"box":"…"} there.',
  HtmlPageNode: "Its inputs are the variables its page reads, listed in sideVars.",
  ReportNode: "Its inputs are the {{ name }} tags in its body.",
  NoteNode: "Its inputs are the {{ name }} tags in its body.",
};

const INIT_KEY_SET = new Set<string>([...INIT_FIELD_ORDER, ...INIT_EXTRA_FIELD_ORDER]);

/** A card of each type as it is born, to read what kind of value each setting holds. */
const FRESH = new Map<string, Record<string, unknown> | null>();
function freshOf(type: string, Ctor: new () => unknown): Record<string, unknown> | null {
  if (!FRESH.has(type)) {
    let inst: Record<string, unknown> | null = null;
    try { inst = new Ctor() as Record<string, unknown>; } catch { inst = null; }
    FRESH.set(type, inst);
  }
  return FRESH.get(type) ?? null;
}

export function validateGraph(
  g: SavedGraph,
  lineOf?: (name: string) => number | null,
  opts?: { allowCycles?: boolean },
): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const registry = ctorRegistry();
  const at = (name: string | null): number | null => (name && lineOf ? lineOf(name) : null);
  const displayName = (sn: SavedNode): string => sn.name ?? sn.id;

  if (g.v !== CURRENT_SAVE_VERSION) {
    issues.push({ line: null, node: null, message: `save version ${g.v} is not this build's ${CURRENT_SAVE_VERSION}. The loader opens only the current format.` });
  }

  // One headless instance per node: init can change the socket set, so a per-class cache would lie.
  const instances = new Map<string, { inputs: PortMap; outputs: PortMap; hasLiterals: boolean; hasStringLiterals: boolean } | null>();
  const byId = new Map<string, SavedNode>();

  for (const sn of g.nodes) {
    const name = displayName(sn);
    byId.set(sn.id, sn);

    if (typeof sn.name === "string" && !NAME_RE.test(sn.name)) {
      issues.push({ line: at(name), node: name, message: `node name "${sn.name}" is not a valid identifier (letters/digits/underscore, not starting with a digit).` });
    }

    const Ctor = registry.get(sn.type);
    if (!Ctor) {
      issues.push({ line: at(name), node: name, message: `unknown node type "${sn.type}"${nearestType(sn.type, registry.keys())}: the permissive loader would keep it only as a Placeholder. Types are class names (\`npm run ai-grounding\` lists them all).` });
      instances.set(sn.id, null);
      continue;
    }

    let inst: InstanceType<typeof Ctor>;
    try {
      inst = new Ctor({ ...sn.init });
    } catch (e) {
      issues.push({ line: at(name), node: name, message: `constructing ${sn.type} with this init threw: ${e instanceof Error ? e.message : String(e)}.` });
      instances.set(sn.id, null);
      continue;
    }
    const anyInst = inst as unknown as Record<string, unknown>;

    const litKeys = Object.keys((anyInst.literals as object) ?? {});
    const strKeys = Object.keys((anyInst.stringLiterals as object) ?? {});
    const inputKeys = Object.keys((anyInst.inputs as object) ?? {});
    const initOk = (k: string): boolean =>
      INIT_KEY_SET.has(k) || k in anyInst || litKeys.includes(k) || strKeys.includes(k) || inputKeys.includes(k) ||
      (k === "valueKeys" && (typeof anyInst.addValueInput === "function" || typeof anyInst.addValuePair === "function")) ||
      (k === "internal" && typeof anyInst.snapshotInternal === "function");
    // An input's typed value is a literal, written `lit:` or `str:`. A few cards take it as a setting too (Slider's min);
    // on the rest it would load as nothing.
    const changesSave = (k: string): boolean => {
      const { [k]: _left, ...rest } = sn.init ?? {};
      try { return JSON.stringify(extractInit(inst!)) !== JSON.stringify(extractInit(new Ctor(rest))); } catch { return true; }
    };
    // Kept as it was written, or the card saves differently for having been given it.
    const keptByCard = (k: string, v: unknown) => changesSave(k) ||
      [anyInst, anyInst.literals, anyInst.stringLiterals].some((o) => o != null && Object.is((o as Record<string, unknown>)[k], v));
    for (const [k, v] of Object.entries(sn.init ?? {})) {
      if (inputKeys.includes(k) && !keptByCard(k, v)) {
        const how = typeof v === "string" ? "str" : "lit";
        issues.push({ line: at(name), node: name, message: `${k}=${JSON.stringify(v)}: ${k} is an input on ${sn.type}, so its typed value is ${how}:${k}=${JSON.stringify(v)}. As written it would be silently ignored.` });
        continue;
      }
      if (!initOk(k)) {
        const candidates = new Set<string>([...INIT_KEY_SET, ...litKeys, ...strKeys]);
        issues.push({ line: at(name), node: name, message: `unknown init field "${k}"${nearest(k, candidates)}: ${sn.type} carries no such field, so this value would be silently ignored.` });
      }
    }

    const vocabField = vocabFieldOf(inst) ?? "op";
    const vocab = opVocabByCtor().get(sn.type);
    if (sn.init && "op" in sn.init && vocabField !== "op" && vocab) {
      issues.push({ line: at(name), node: name, message: `${sn.type} has no op: write ${vocabField}=${JSON.stringify(sn.init.op)}, or this value would be silently ignored.` });
    }
    const opValue = sn.init?.[vocabField];
    if (typeof opValue === "string" && vocab && vocab.size >= 2 && !vocab.has(opValue)) {
      const what = vocabField === "op" ? "Ops" : "Values";
      issues.push({ line: at(name), node: name, message: `unknown ${vocabField} "${opValue}" for ${sn.type}${nearest(opValue, vocab.keys())}. ${what}: ${keyList([...vocab.keys()])}.` });
    }

    // A setting typed as a fixed set of words takes only those (`scripts/setting-choices.mjs` reads them off the types).
    const choices = (settingChoices as Record<string, Record<string, string[]>>)[sn.type] ?? {};
    for (const [k, allowed] of Object.entries(choices)) {
      const v = sn.init?.[k];
      if (k === vocabField || typeof v !== "string" || allowed.includes(v)) continue;
      issues.push({ line: at(name), node: name, message: `unknown ${k} "${v}" for ${sn.type}${nearest(v, allowed)}. Values: ${keyList(allowed)}.` });
    }

    // A setting written as the wrong kind of value (`value=3` where the card keeps text) is kept as written and then
    // read as nothing, so it is refused here with the form that works.
    const fresh = freshOf(sn.type, Ctor);
    for (const [k, v] of Object.entries(sn.init ?? {})) {
      const d = fresh?.[k];
      const fix =
        typeof d === "string" && (typeof v === "number" || typeof v === "boolean") ? `text, so write ${k}=${JSON.stringify(String(v))}`
        : typeof d === "number" && typeof v === "string" ? `a number, so write ${k}=${Number.isFinite(Number(v)) && v.trim() !== "" ? Number(v) : "<number>"}`
        : typeof d === "boolean" && (typeof v === "number" || typeof v === "string") ? `true or false, so write ${k}=true or ${k}=false`
        : null;
      if (fix) issues.push({ line: at(name), node: name, message: `${k}=${JSON.stringify(v)}: ${k} on ${sn.type} is ${fix}. As written it would be read as blank or 0.` });
    }

    // A setting built some other way than its card reads is dropped with no word, so it is refused with the shape that works.
    const shapes = (settingShapes as Record<string, Record<string, string>>)[sn.type] ?? {};
    const size = (v: unknown): number => (v && typeof v === "object" ? Object.keys(v).length : 0);
    for (const [k, shape] of Object.entries(shapes)) {
      const v = sn.init?.[k];
      if (v === undefined || v === null || v === "" || (sn.type === "PivotNode" && PIVOT_CHECKED.has(k))) continue;
      const wrongKind = typeof v !== "object" || (/\]$/.test(shape) ? !Array.isArray(v) : /^\{.*\}$/.test(shape) && Array.isArray(v));
      if (wrongKind || (size(v) > 0 && k in anyInst && size(anyInst[k]) === 0)) {
        issues.push({ line: at(name), node: name, message: `${k}=${JSON.stringify(v).slice(0, 200)}: ${k} on ${sn.type} is ${shape}. As written it would be read as nothing. The card's entry says what goes in it.` });
      }
    }

    // A pivot saves its sorts and its calculated fields' places by name. A position, as both once were, would be read
    // as none, so it is refused with the form that works.
    if (sn.type === "PivotNode") {
      for (const k of ["rowSort", "colSort"] as const) {
        const v = sn.init?.[k];
        if (v == null || v === 0 || readPivotSort(v)) continue;
        issues.push({ line: at(name), node: name, message: `${k}=${JSON.stringify(v)}: a pivot's sort names what it sorts by, so write ${k}={"by":"value","name":"<a value>","desc":true} (by is field, value or calc; a calculated field by its id). As written it would be read as no sort.` });
      }
      const places = sn.init?.calcPlace;
      if (places != null && (!Array.isArray(places) || readCalcPlaces(places).length !== places.length)) {
        issues.push({ line: at(name), node: name, message: `calcPlace=${JSON.stringify(places)}: a calculated field's place names the value it sits before, so write calcPlace=[["<field id>","<a value>"]] (null for after the values, false for off the pivot). As written it would be read as no places.` });
      }
    }

    const internal = sn.init?.internal as { nodes?: unknown; connections?: unknown } | undefined;
    if (internal && Array.isArray(internal.nodes) && Array.isArray(internal.connections)) {
      const sub: SavedGraph = {
        v: CURRENT_SAVE_VERSION,
        nodes: (internal.nodes as CompositeSavedNode[]).map((n): SavedNode => ({ ...n, x: n.x ?? 0, y: n.y ?? 0, init: n.init ?? {} })),
        connections: internal.connections as SavedConnection[],
      };
      const allowCycles = sn.init?.runMode === "simulation";
      for (const si of validateGraph(sub, undefined, { allowCycles })) {
        issues.push({ line: at(name), node: name, severity: si.severity, message: `inside the composite: ${si.message}` });
      }
    }
    const info = {
      inputs: portsOf(anyInst.inputs as Record<string, unknown> | undefined),
      outputs: portsOf(anyInst.outputs as Record<string, unknown> | undefined),
      hasLiterals: typeof anyInst.literals === "object" && anyInst.literals !== null,
      hasStringLiterals: typeof anyInst.stringLiterals === "object" && anyInst.stringLiterals !== null,
    };
    instances.set(sn.id, info);

    // A value no field reads is dropped on load ([[inline-literal-maps#One field per input]]).
    restoreLiterals(inst, sn);
    const kept = { lit: (anyInst.literals ?? {}) as object, str: (anyInst.stringLiterals ?? {}) as object };
    const unread = (k: string, map: "lit" | "str"): void =>
      void issues.push({ line: at(name), node: name, message: `${map}:${k}: no field on ${sn.type} reads this value (its input's field is ${literalFieldOf(anyInst as unknown as LiteralFieldHost, k)}), so the loader would drop it.` });

    // A value typed as `lit:` or `str:` that is one of the card's own settings: say how a setting is written, in the
    // kind of value the card keeps it as.
    const asSetting = (k: string, v: unknown): string => {
      if (!([...INIT_FIELD_ORDER, ...INIT_EXTRA_FIELD_ORDER] as readonly string[]).includes(k) || !(k in (anyInst as object))) return "";
      const d = fresh?.[k];
      const kept = typeof d === "string" ? String(v) : typeof d === "number" && Number.isFinite(Number(v)) ? Number(v) : v;
      return ` \`${k}\` is a setting on this card: write \`${k}=${JSON.stringify(kept)}\`.`;
    };
    // An input with no field takes its value from a cable alone.
    const asCable = (k: string): string =>
      inputKeys.includes(k) ? ` \`${k}\` is an input with no field to type in: cable a Value Input into it (\`${k}<-Name.value\`).` : "";
    // A key that names no input, and that the card isn't born holding, is read by nothing: the loader keeps it in
    // the map (a card's own keys live there too, and a card with no inputs keeps only its own), so a misspelled input (`str:column` for Get Column's `name`) would
    // load, compute from a blank and say nothing.
    // A card's `savedFields` are settings it keeps in the literal maps with no socket (the Chart Builder's picks).
    const savedFields = (Ctor as unknown as { savedFields?: ReadonlySet<string> }).savedFields;
    const strayKey = (k: string, map: "literals" | "stringLiterals"): boolean =>
      inputKeys.length > 0 && !inputKeys.includes(k) && !savedFields?.has(k) && !(k in ((fresh?.[map] as object | undefined) ?? {})) && fresh !== null;
    const stray = (k: string, map: "lit" | "str"): void => {
      const own = Object.keys((fresh?.[map === "lit" ? "literals" : "stringLiterals"] as object | undefined) ?? {});
      issues.push({ line: at(name), node: name, message: `${map}:${k}: ${sn.type} has no input or field named "${k}"${nearest(k, new Set([...inputKeys, ...own]))}, so this value would be silently ignored. Inputs: ${keyList(inputKeys)}.` });
    };
    for (const k of Object.keys(sn.literals ?? {})) {
      if (!info.hasLiterals) {
        issues.push({ line: at(name), node: name, message: `lit:${k}: ${sn.type} takes no inline numeric literals (it declares no \`literals\` map), so the loader would silently drop this value.${asSetting(k, sn.literals![k]) || asCable(k)}` });
      } else if (typeof sn.literals![k] !== "number") {
        issues.push({ line: at(name), node: name, message: `lit:${k} must be a number (got ${JSON.stringify(sn.literals![k])}). Non-numeric inline values use str:.` });
      } else if (!(k in kept.lit)) {
        unread(k, "lit");
      } else if (strayKey(k, "literals")) {
        stray(k, "lit");
      }
    }
    for (const k of Object.keys(sn.stringLiterals ?? {})) {
      if (!info.hasStringLiterals) {
        issues.push({ line: at(name), node: name, message: `str:${k}: ${sn.type} takes no inline text literals (it declares no \`stringLiterals\` map), so the loader would silently drop this value.${asSetting(k, sn.stringLiterals![k]) || asCable(k)}` });
      } else if (typeof sn.stringLiterals![k] !== "string") {
        issues.push({ line: at(name), node: name, message: `str:${k} must be a string (got ${JSON.stringify(sn.stringLiterals![k])}).` });
      } else if (!(k in kept.str)) {
        unread(k, "str");
      } else if (strayKey(k, "stringLiterals")) {
        stray(k, "str");
      }
    }
  }

  const wiredCount = new Map<string, number>(); // "targetId\u0000input" → cables in
  for (const c of g.connections) {
    const tgt = byId.get(c.target);
    const src = byId.get(c.source);
    const tgtName = tgt ? displayName(tgt) : c.target;

    if (!tgt) {
      issues.push({ line: null, node: null, message: `connection into unknown node "${c.target}"${nearest(c.target, [...byId.values()].map(displayName))}.` });
      continue;
    }
    if (!src) {
      issues.push({ line: at(tgtName), node: tgtName, message: `input "${c.targetInput}" wires from unknown node "${c.source}"${nearest(c.source, [...byId.values()].map(displayName))}.` });
      continue;
    }
    const srcName = displayName(src);
    const tgtInfo = instances.get(tgt.id);
    const srcInfo = instances.get(src.id);

    let inPort: PortMap[string] | undefined;
    if (tgtInfo) {
      inPort = tgtInfo.inputs[c.targetInput];
      const keys = Object.keys(tgtInfo.inputs);
      // A card whose inputs come from a setting drops a cable to one the setting doesn't name.
      const from = INPUTS_FROM[tgt.type ?? ""];
      if (!inPort) {
        issues.push({ line: at(tgtName), node: tgtName, message: `no input "${c.targetInput}" on ${tgt.type}${nearest(c.targetInput, keys)}. ${keys.length > 0 ? `Inputs: ${keyList(keys)}.` : "It has no inputs."}${from ? ` ${from}` : ""}` });
      }
    }
    let outPort: PortMap[string] | undefined;
    if (srcInfo && Object.keys(srcInfo.outputs).length > 0) {
      outPort = srcInfo.outputs[c.sourceOutput];
      if (!outPort) {
        issues.push({ line: at(tgtName), node: tgtName, message: `input "${c.targetInput}" wires from ${srcName}.${c.sourceOutput}, but ${src.type} has no output "${c.sourceOutput}"${nearest(c.sourceOutput, Object.keys(srcInfo.outputs))}. Outputs: ${keyList(Object.keys(srcInfo.outputs))}.` });
      }
    }

    if (inPort?.dataType && outPort?.dataType && !canConnect(outPort.dataType, inPort.dataType)) {
      issues.push({ line: at(tgtName), node: tgtName, message: `${srcName}.${c.sourceOutput} (${outPort.dataType}) can't feed "${c.targetInput}" (${inPort.dataType}): ${refusalReason(outPort.dataType, inPort.dataType)}. The live editor refuses this cable; the loader would drop it silently.` });
    }

    if (inPort) {
      const key = `${tgt.id}\u0000${c.targetInput}`;
      const n = (wiredCount.get(key) ?? 0) + 1;
      wiredCount.set(key, n);
      if (n === 2 && !inPort.multiple) {
        issues.push({ line: at(tgtName), node: tgtName, message: `input "${c.targetInput}" is wired more than once but accepts a single cable.` });
      }
    }
  }

  for (const sn of g.nodes) {
    if (sn.type !== "GroupNode") continue;
    const members = (sn.init as { members?: unknown } | undefined)?.members;
    for (const m of Array.isArray(members) ? members : []) {
      const inner = byId.get(String(m));
      if (inner?.type === "GroupNode") {
        issues.push({ line: at(displayName(sn)), node: displayName(sn), message: `group ${displayName(inner)} is a member of this group: groups don't nest. Make them side-by-side groups.` });
      }
    }
  }

  if (!opts?.allowCycles) {
    const cycleNames = findCycle(g);
    if (cycleNames) {
      issues.push({ line: null, node: null, severity: "warning", message: `dependency cycle: ${cycleNames.join(" → ")}. These nodes will compute as #CIRC!.` });
    }
  }

  return issues;
}

function findCycle(g: SavedGraph): string[] | null {
  const indeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  const nameOf = new Map<string, string>();
  // A cable into a Delayed Pass card carries last pass's value, so it closes no cycle ([[compute-pass#Delayed Pass]]).
  const delayed = new Set(g.nodes.filter((n) => n.type === "DelayedPassNode").map((n) => n.id));
  for (const n of g.nodes) { indeg.set(n.id, 0); nameOf.set(n.id, n.name ?? n.id); }
  for (const c of g.connections) {
    if (!indeg.has(c.source) || !indeg.has(c.target) || delayed.has(c.target)) continue;
    indeg.set(c.target, (indeg.get(c.target) ?? 0) + 1);
    (adj.get(c.source) ?? adj.set(c.source, []).get(c.source)!).push(c.target);
  }
  const queue = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id);
  let removed = 0;
  while (queue.length > 0) {
    const id = queue.pop()!;
    removed++;
    for (const t of adj.get(id) ?? []) {
      const d = (indeg.get(t) ?? 0) - 1;
      indeg.set(t, d);
      if (d === 0) queue.push(t);
    }
  }
  if (removed === g.nodes.length) return null;
  const leftover = [...indeg.entries()].filter(([, d]) => d > 0).map(([id]) => nameOf.get(id) ?? id);
  return leftover.sort();
}


interface TextValidation {
  issues: GraphIssue[];
  graph: SavedGraph | null;
}

export function validateText(text: string): TextValidation {
  const issues: GraphIssue[] = [];
  const allLines = text.split("\n");
  const sepIdx = allLines.indexOf("---");
  if (sepIdx === -1) {
    issues.push({ line: null, node: null, message: `missing the "---" separator line. The sidecar JSON block after it is required (an empty graph's sidecar is just {}).` });
  }
  const nodeLineEnd = sepIdx === -1 ? allLines.length : sepIdx;

  type Parsed = ReturnType<typeof parseNodeLine> & { line: number };
  const parsed: Parsed[] = [];
  let grammarClean = sepIdx !== -1;
  for (let i = 0; i < nodeLineEnd; i++) {
    const line = allLines[i];
    if (line.length === 0) continue;
    try {
      parsed.push({ ...parseNodeLine(line), line: i + 1 });
    } catch (e) {
      grammarClean = false;
      issues.push({ line: i + 1, node: null, message: e instanceof Error ? e.message : String(e) });
    }
  }

  const lineByName = new Map<string, number>();
  for (const p of parsed) {
    if (lineByName.has(p.name)) {
      grammarClean = false;
      issues.push({ line: p.line, node: p.name, message: `duplicate node name "${p.name}" (first used on line ${lineByName.get(p.name)}).` });
    } else {
      lineByName.set(p.name, p.line);
    }
  }

  let sidecar: Record<string, unknown> = {};
  if (sepIdx !== -1) {
    const sidecarText = allLines.slice(sepIdx + 1).join("\n").trim();
    if (sidecarText.length > 0) {
      try {
        sidecar = JSON.parse(sidecarText) as Record<string, unknown>;
      } catch (e) {
        grammarClean = false;
        issues.push({ line: sepIdx + 2, node: null, message: `sidecar is not valid JSON: ${e instanceof Error ? e.message : String(e)}.` });
      }
    }
  }

  let graph: SavedGraph | null = null;
  if (grammarClean) {
    graph = readTextForm(text);
  } else if (parsed.length > 0) {
    const seen = new Set<string>();
    const salvage = parsed.filter((p) => (seen.has(p.name) ? false : (seen.add(p.name), true)));
    graph = {
      v: typeof sidecar.v === "number" ? sidecar.v : CURRENT_SAVE_VERSION,
      nodes: salvage.map((p) => {
        const sn: SavedNode = { id: p.name, type: p.type, name: p.name, x: 0, y: 0, init: p.init };
        if (p.hasLiterals) sn.literals = p.literals;
        if (p.hasStringLiterals) sn.stringLiterals = p.stringLiterals;
        return sn;
      }),
      connections: salvage.flatMap((p) =>
        p.conns.map((c) => ({ source: c.sourceName, sourceOutput: c.sourceOutput, target: p.name, targetInput: c.targetInput })),
      ),
    };
  }

  if (graph) {
    issues.push(...validateGraph(graph, (name) => lineByName.get(name) ?? null));

    const names = new Set(graph.nodes.map((n) => n.name ?? n.id));
    const refIssue = (section: string, name: unknown) => {
      if (typeof name === "string" && !names.has(name)) {
        issues.push({ line: null, node: null, message: `sidecar ${section} references unknown node "${name}"${nearest(name, names)}.` });
      }
    };
    for (const k of Object.keys((sidecar.positions as Record<string, unknown>) ?? {})) refIssue("positions", k);
    for (const s of (sidecar.standoffs as Array<{ a?: { nodeId?: unknown }; b?: { nodeId?: unknown } }>) ?? []) {
      refIssue("standoffs", s?.a?.nodeId);
      refIssue("standoffs", s?.b?.nodeId);
    }
    for (const p of (sidecar.pins as Array<{ nodeId?: unknown }>) ?? []) refIssue("pins", p?.nodeId);
    for (const c of (sidecar.comments as Array<{ nodeId?: unknown }>) ?? []) refIssue("comments", c?.nodeId);
    for (const f of (sidecar.frameFormats as Array<{ nodeId?: unknown }>) ?? []) refIssue("frameFormats", f?.nodeId);
  }

  return { issues, graph };
}

export function hardIssues(issues: GraphIssue[]): GraphIssue[] {
  return issues.filter((i) => i.severity !== "warning");
}

export function formatIssues(issues: GraphIssue[]): string {
  return issues
    .map((i) => {
      const where = i.line !== null ? `line ${i.line}` : "graph";
      const who = i.node ? ` [${i.node}]` : "";
      const sev = i.severity === "warning" ? "warning: " : "";
      return `${where}${who}: ${sev}${i.message}`;
    })
    .join("\n");
}
