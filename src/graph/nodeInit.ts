// [[A1]] visualGraphCalculator, [[save-format#A save loses nothing quietly]]
// What a save holds of a card: its init fields, captured as plain JSON. Free of the editor, so a card's body on the
// core (nodeOnCore.ts) and the Obsidian plugin can read it.
import type { GraphNode } from "./graphModel";
import { readPivotView, savedPivotView } from "./pivotLayout";

// textForm.ts's writer shares this order: appending is safe, reordering rewrites every existing save.
export const INIT_FIELD_ORDER = [
  "label", "op", "form", "value", "unitSuffix", "fromUnit", "toUnit", "lanes", "matchMode", "matchCase", "matchEnd", "searchMode", "paymentTiming", "ignoreEmpty", "noCommas", "hostNodeId", "socketKey", "side", "format", "customPattern", "decimalDigits", "decimalMode", "unit", "customUnit", "socketDataType", "expr", "params", "locked", "axis", "op2", "combine", "textCase", "bold", "italic", "textScale", "textAlign", "textMarkdown", "textMono", "logicalStyle", "lambdaView", "chartFontScale", "grouping", "negativeStyle", "scaleMode", "advancedOpen", "match",
  "tableText", "frameText", "pointsText", "url", "fileName", "assetPath", "path", "subfolder", "refreshMinutes", "tableIndex", "query", "dir", "how", "asofDirection", "mode", "precision", "progress", "criticalPaths", "inFormat", "outFormat", "provider",
  "inputAngle", "outputAngle", "inputTightness", "outputTightness", "angle",
  "selectedColumn", "selectedValues", "selectedLayer", "multiSelect", "forecast", "offDiag", "readAs", "addAs", "activeIndex", "target", "castTo", "colType", "dataType", "angleMode", "lambdaKeys", "sideVars",
  "hoverColor",
  "totalDepth", "rowTotalDepth", "colTotalDepth", "rowSort", "colSort", "relativeTo", "normalize", "detail",
  "members", "color", "collapsed", "width", "height", "lockedPosition", "title", "body", "seq", "defaultValue",
  "checkNotNull", "checkUnique", "checkRange", "checkRegex", "checkAllowed", "integer",
  "runMode", "simulationSteps", "stopWhenPortId", "stopWhenOp", "stopWhenValue", "byRowPortId", "embeds", "steps",
  "wrap", "method", "ceiling", "model", "standardize",
  "action", "agg", "order", "condition", "algorithm", "substance", "bands", "material", "symbol",
  "layoutHidden", "cardLayoutHidden",
  "inheritFormat",
  "chip",
  "pickedLabel",
  "pastDays", "forecastDays",
  "country", "region", "year",
  "qrTemplate",
  "vault", "folder", "glob", "nameFormat", "includeBody", "addMissing", "writeBase", "createNotes",
  "cubeText",
  "stamp", "split",
  "pageName",
  "scanBy", "skipCells", "indexAxes",
  "byCol", "exactlyOnce",
  "typedKeys",
  "demandDistribution",
  "choices",
  "layout",
  "margin", "direction",
  "diagonal",
  "byRowLive", "includeTasks", "includeTables", "includeFields", "includeBacklinks",
  "dateOrder", "shortYears",
  "columnTypes",
  "exportTotals",
  "tableName",
  "scope",
  "stepStart",
  "turns",
  "reach", "ends", "orderDir", "stuck", "goal", "varType", "direction", "orderBy", "transitionsDirection", "transitionsMatch", "transitionsOf", "transitionsUnlisted",
  "styleFile",
  "boardLocked",
  "granularity", "startDate", "endDate",
  "runScripts",
  "stat",
  "salesPer", "counted",
  "shape", "layer", "paint", "relief", "reliefName", "sea", "scale", "notesOf",
] as const;

export const INIT_EXTRA_FIELD_ORDER = [
  "funcs", "filterExclude", "condConfig", "fieldTypes", "titles", "selectedKeys", "varDescriptions", "varUnits", "varRequired", "bindings",
  "keyOrder", "pivotView", "detailFields", "boxColors", "boxViews", "refViews", "regionMarks", "regionLabels", "regionValues",
  "literalKinds", "cellEdits", "calcPlace", "assigned", "limitList", "controlList", "board", "boxStyles", "renames", "kept",
] as const;

/** The saved fields only the canvas reads (a card's size, fold, colour, place, text styling): a card's call leaves them
 *  out, so resizing or recoloring a card leaves its call as the core holds it (graph-core.md § Direct calls). No body
 *  on the core reads one (`namedEdits.test.ts`). */
export const VIEW_FIELDS = [
  "width", "height", "collapsed", "color", "lockedPosition", "layoutHidden", "cardLayoutHidden", "advancedOpen", "chartFontScale", "boardLocked",
  "textScale", "textAlign", "bold", "italic", "textMono", "textMarkdown",
] as const;

const INIT_INDEX = new Map<string, number>(INIT_FIELD_ORDER.map((k, i) => [k, i]));
const inherited = new WeakMap<object, number[]>();

/** The positions of the saved names a prototype chain defines (a getter, a method), read once per prototype. */
function inheritedInitKeys(proto: object | null): number[] {
  if (!proto) return [];
  let keys = inherited.get(proto);
  if (!keys) {
    const found = new Set<number>();
    for (let p: object | null = proto; p; p = Object.getPrototypeOf(p) as object | null) {
      for (const k of Object.getOwnPropertyNames(p)) {
        const i = INIT_INDEX.get(k);
        if (i !== undefined) found.add(i);
      }
    }
    keys = [...found];
    inherited.set(proto, keys);
  }
  return keys;
}

export function extractInit(src: GraphNode): Record<string, unknown> {
  const n = src as unknown as Record<string, unknown>;
  const init: Record<string, unknown> = {};
  // The saved names the card has, own or inherited, in their order ([[engineering#Performance]]: a call reads it every pass).
  const at = [...inheritedInitKeys(Object.getPrototypeOf(n) as object | null)];
  for (const k of Object.getOwnPropertyNames(n)) {
    const i = INIT_INDEX.get(k);
    if (i !== undefined) at.push(i);
  }
  at.sort((a, b) => a - b);
  let prev = -1;
  for (const i of at) {
    if (i === prev) continue;
    prev = i;
    const key = INIT_FIELD_ORDER[i];
    const v = n[key];
    // A method is no field: a split card's `body()` shares its name with a Note's saved `body`.
    if (v !== undefined && typeof v !== "function") init[key] = v;
  }
  if (n.funcs && typeof n.funcs === "object") {
    init.funcs = { ...(n.funcs) };
  }
  if (n.filterExclude && typeof n.filterExclude === "object") {
    init.filterExclude = Object.fromEntries(
      Object.entries(n.filterExclude as Record<string, string[]>).map(([k, v]) => [k, [...v]]),
    );
  }
  if (n.pivotView && typeof n.pivotView === "object") {
    const saved = savedPivotView(readPivotView(n.pivotView));
    if (saved) init.pivotView = saved;
  }
  if (Array.isArray(n.detailFields) && n.detailFields.length) init.detailFields = [...(n.detailFields as string[])];
  if (Array.isArray(n.cellEdits) && n.cellEdits.length) {
    init.cellEdits = (n.cellEdits as { row: string; column: string; value: string }[]).map((e) => ({ row: e.row, column: e.column, value: e.value }));
  }
  // A pivot's sorts and its calculated fields' places are copied, so a save never shares them with the live card.
  for (const k of ["rowSort", "colSort"] as const) if (init[k] && typeof init[k] === "object") init[k] = { ...(init[k]) };
  if (Array.isArray(n.calcPlace) && n.calcPlace.length) init.calcPlace = (n.calcPlace as unknown[][]).map((p) => [...p]);
  if (Array.isArray(n.limitList) && n.limitList.length) init.limitList = (n.limitList as object[]).map((l) => ({ ...l }));
  // What was kept from a World Map.
  if (Array.isArray(n.kept) && n.kept.length) init.kept = (n.kept as object[]).map((k) => ({ ...k }));
  const board = n.board as { items?: unknown[] } | undefined;
  if (board && Array.isArray(board.items) && board.items.length) init.board = JSON.parse(JSON.stringify(board));
  if (n.boxStyles && typeof n.boxStyles === "object" && Object.keys(n.boxStyles).length) init.boxStyles = JSON.parse(JSON.stringify(n.boxStyles));
  // A Controls card's controls, each with its picks copied, so a save never shares them with the live card.
  if (Array.isArray(n.controlList) && n.controlList.length) {
    init.controlList = (n.controlList as { picked?: unknown[] }[]).map((c) => (c.picked ? { ...c, picked: [...c.picked] } : { ...c }));
  }
  // A Categorize card's sort, copied the same way.
  if (Array.isArray(n.assigned) && n.assigned.length) init.assigned = (n.assigned as [string, string[]][]).map(([c, ks]) => [c, [...ks]]);
  for (const k of ["boxColors", "boxViews", "refViews", "regionMarks", "regionLabels", "regionValues", "literalKinds", "renames"] as const) {
    if (n[k] && typeof n[k] === "object" && Object.keys(n[k]).length) init[k] = { ...(n[k]) };
  }
  if (n.condConfig && typeof n.condConfig === "object") {
    const liveInputs = (n.inputs ?? {}) as Record<string, unknown>;
    init.condConfig = Object.fromEntries(
      Object.entries(n.condConfig as Record<string, object>)
        .filter(([k]) => `value${k}` in liveInputs || `column${k}` in liveInputs)
        .map(([k, v]) => [k, { ...v }]),
    );
  }
  if (n.keyOrder && typeof n.keyOrder === "object") {
    const liveInputs = (n.inputs ?? {}) as Record<string, unknown>;
    const entries = Object.entries(n.keyOrder as Record<string, string>).filter(([k]) => `key${k}` in liveInputs);
    if (entries.length) init.keyOrder = Object.fromEntries(entries);
  }
  if (n.fieldTypes && typeof n.fieldTypes === "object") {
    init.fieldTypes = { ...(n.fieldTypes) };
  }
  if (Array.isArray(n.selectedKeys)) {
    const liveInputs = (n.inputs ?? {}) as Record<string, unknown>;
    const kept = (n.selectedKeys as string[]).filter((k) => k in liveInputs);
    if (kept.length) init.selectedKeys = kept;
    else delete init.selectedKeys;
  }
  if (n.varDescriptions && typeof n.varDescriptions === "object") {
    const live = new Set((n.varNames as string[] | undefined) ?? []);
    const entries = Object.entries(n.varDescriptions as Record<string, string>)
      .filter(([k, v]) => live.has(k) && v.trim() !== "");
    if (entries.length) init.varDescriptions = Object.fromEntries(entries);
  }
  if (n.varUnits && typeof n.varUnits === "object") {
    const live = new Set((n.varNames as string[] | undefined) ?? []);
    const entries = Object.entries(n.varUnits as Record<string, string>).filter(([k, v]) => live.has(k) && v !== "");
    if (entries.length) init.varUnits = Object.fromEntries(entries);
  }
  if (Array.isArray(n.varRequired)) {
    const live = new Set((n.varNames as string[] | undefined) ?? []);
    const kept = (n.varRequired as string[]).filter((k) => live.has(k));
    if (kept.length) init.varRequired = kept;
    else delete init.varRequired;
  }
  if (n.bindings && typeof n.bindings === "object") {
    const live = new Set((n.defVars as string[] | undefined) ?? []);
    const entries = Object.entries(n.bindings as Record<string, string>)
      .filter(([k, v]) => live.has(k) && v !== "")
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (entries.length) init.bindings = Object.fromEntries(entries);
  }
  const savedId = typeof n.savedInternalId === "function"
    ? (n.savedInternalId as (id: string) => string).bind(n)
    : (id: string) => id;
  const savedPort = (p: { internalNodeId?: unknown }) =>
    (typeof p.internalNodeId === "string" ? { ...p, internalNodeId: savedId(p.internalNodeId) } : { ...p });
  if (Array.isArray(n.inputPorts)) {
    init.inputPorts = (n.inputPorts as { internalNodeId?: unknown }[]).map(savedPort);
  }
  if (Array.isArray(n.outputPorts)) {
    init.outputPorts = (n.outputPorts as { internalNodeId?: unknown }[]).map(savedPort);
  }
  if (Array.isArray(n.scenarios)) {
    init.scenarios = (n.scenarios as Array<{ id: string; name: string; overrides: Record<string, unknown> }>)
      .map((s) => ({ id: s.id, name: s.name, overrides: { ...s.overrides } }));
  }
  if (n.dataTableValues && typeof n.dataTableValues === "object") {
    init.dataTableValues = Object.fromEntries(
      Object.entries(n.dataTableValues as Record<string, unknown[]>).map(([k, v]) => [k, [...v]]),
    );
  }
  if (n.goalSeek && typeof n.goalSeek === "object") {
    init.goalSeek = { ...(n.goalSeek) };
  }
  if (n.monteCarlo && typeof n.monteCarlo === "object") {
    init.monteCarlo = { ...(n.monteCarlo) };
  }
  if (typeof n.uncertainty === "number" && n.uncertainty > 0) {
    init.uncertainty = n.uncertainty;
    if (n.distribution === "uniform") init.distribution = "uniform";
  }
  if (typeof n.snapshotInternal === "function") {
    init.internal = (n.snapshotInternal as () => unknown)();
  }
  if ((typeof n.addValueInput === "function" || typeof n.addValuePair === "function") && n.inputs) {
    init.valueKeys = Object.keys(n.inputs);
  }
  return init;
}

/** What a card's call holds of its save: `extractInit` without the `VIEW_FIELDS`. */
export function callInit(src: GraphNode): Record<string, unknown> {
  const init = extractInit(src);
  for (const k of VIEW_FIELDS) delete init[k];
  return init;
}
