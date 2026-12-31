// [[B11]], [[C48]], [[C49]]
import type { FormatAnnotation } from "../formatAnnotationStore";
import type { ColumnPickerSpec } from "./columnPickerHook";
import { GraphInput, GraphNode, GraphOutput } from "../graphModel";
import { type KeyedKind } from "../literalFields";
import { nodeOnCore } from "../nodeOnCore";
import { numListSocket, strListSocket, dateListSocket, logicalListSocket, comboOfFamily, typeAtRank, listSocket, tableSocket, type SocketDataType, type SolenoidSocket } from "../sockets";
import { getOwningEditor, getOwningView } from "../activeGraph";
import { dropInputCables } from "../components/cablePrune";
import { retypeOutputCables } from "../fcReconcile";
import { cardShapeOnCore, type Shape } from "../frameShape";
import type { Cell as AnyCell } from "./coerce";
import { listIn, listOut, numIn, numOut, numListIn, numListOut, logicalListIn, anyIn, anyComboIn, trueAnyIn, trueAnyOut, strIn, logicalOut, logicalComboOut, frameOut, anyListIn, adoptiveListIn, adoptiveListOut, tableIn, tableOut, adoptiveTableIn, adoptiveTableOut, cubeAdoptIn, anyDataIn, adoptiveDataOut, type ShapeMode } from "./shared";
import { rolesFrom, setting, LEFT_OUT, type InputRole } from "../inputRoles";
import type { PassthroughSpec, ProjectContext } from "./passthrough";
import type { FormatCarrySpec } from "./formatCarry";
import { pairIdsFromKeys } from "./logic";
import { type FilterCondConfig } from "../frameOps";
import type { SolError } from "../errorValue";
import { type Tri } from "../valueKinds";
import { type UnitCell } from "../unitValue";
import { type Dim, DIMENSIONLESS, dimPow, dimEqual, isDimensionless } from "../dimension";
import { type OutlierMethod, type RunningOp, type XMatchMatchMode, type XMatchSearchMode, type Cell as ListCell, ARG_LIST_OPS } from "./listOps";
import { type FrameValue, type CubeValue, type CubeCell } from "../frame";

// ─── List Input ─────────────────────────────────────────────────────────────

export type ListElemType = "number" | "string" | "date" | "logical";

const LIST_ELEM_SOCKET: Record<ListElemType, SolenoidSocket> = {
  number: numListSocket,
  string: strListSocket,
  date: dateListSocket,
  logical: logicalListSocket,
};

export class ListInputNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    list: "Rows concatenate in order.",
  };

  label: string;
  cachedList: AnyCell[] = [];
  /** The typed text behind each item of `cachedList`, null for a wired one: the popup's Source view. */
  cachedSource: (string | null)[] = [];
  readonly ownsListLiterals = true;
  dataType: ListElemType;
  stringLiterals: Record<string, string> = {};
  nextInputId = 0;
  width = 180;
  height = 200;

  get valueSocket(): SolenoidSocket { return LIST_ELEM_SOCKET[this.dataType]; }

  constructor(init?: { label?: string; valueKeys?: string[]; dataType?: ListElemType }) {
    super("ListInput");
    this.label = init?.label ?? "List Input";
    this.dataType = init?.dataType ?? "number";
    // Load and paste must rebuild the exact keys, or saved literals and cables misalign.
    if (init?.valueKeys?.length) {
      for (const k of init.valueKeys) this.addInputWithKey(k);
    } else {
      this.addValueInput();
    }
    this.addOutput("list", new GraphOutput(this.valueSocket, "List"));
  }

  private addInputWithKey(key: string): void {
    this.addInput(key, new GraphInput(this.valueSocket));
    const n = parseInt(key.replace(/^v/, ""), 10);
    if (Number.isFinite(n)) this.nextInputId = Math.max(this.nextInputId, n + 1);
  }

  addValueInput(): string {
    const key = `v${this.nextInputId}`;
    this.addInputWithKey(key);
    return key;
  }

  removeValueInput(key: string): void {
    this.removeInput(key);
    delete this.stringLiterals[key];
  }

  /** Retypes in place and fires no connection event, so the caller owes retypeOutputCables; false means unchanged. */
  setDataType(dt: ListElemType): boolean {
    if (this.dataType === dt) return false;
    this.dataType = dt;
    const sock = LIST_ELEM_SOCKET[dt];
    for (const key of Object.keys(this.inputs)) {
      const input = this.inputs[key];
      if (input) input.socket = sock;
    }
    const out = this.outputs.list;
    if (out) out.socket = sock;
    return true;
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { list: AnyCell[] };
  }
}

// ─── Series ─────────────────────────────────────────────────────────────────

export type SeriesOp = "range" | "sequence" | "linspace" | "geometric" | "fibonacci" | "repeat";

export const SERIES_OP_META = {
  range:    { label: "Range",    description: "Generates a sequence from Start to Stop inclusive, Step apart. `numpy arange` stops before Stop; Excel's count-first equivalent is the Sequence op." },
  sequence: { label: "SEQUENCE", description: "A Rows × Columns grid starting at Start with Step between each, filled row by row. Columns 1 (the default) gives a plain list. Excel: `SEQUENCE`." },
  linspace: { label: "LinSpace", description: "Generates Count evenly spaced values from Start to End inclusive." },
  geometric: { label: "Geometric", description: "Geometric series: `start × ratio^0`, `start × ratio^1`, …" },
  fibonacci: { label: "Fibonacci", description: "First N Fibonacci numbers: 1, 1, 2, 3, 5, 8, …" },
  repeat:    { label: "Repeat",    description: "An array of one value repeated N times, like `ZEROS` or `ONES`." },
} satisfies Record<SeriesOp, { label: string; description: string }>;

const SERIES_SPECS: Record<SeriesOp, ReadonlyArray<{ key: string; label: string; def?: number }>> = {
  range:    [{ key: "start", label: "Start", def: 0 }, { key: "stop", label: "Stop" }, { key: "step", label: "Step", def: 1 }],
  sequence: [{ key: "count", label: "Rows", def: 10 }, { key: "cols", label: "Columns" }, { key: "start", label: "Start" }, { key: "step", label: "Step" }],
  linspace: [{ key: "start", label: "Start", def: 0 }, { key: "end", label: "End", def: 1 }, { key: "count", label: "Count", def: 10 }],
  geometric: [{ key: "start", label: "Start", def: 1 }, { key: "ratio", label: "Ratio", def: 2 }, { key: "count", label: "Count", def: 8 }],
  fibonacci: [{ key: "count", label: "Count", def: 10 }],
  repeat:    [{ key: "value", label: "Value", def: 0 }, { key: "count", label: "Count", def: 5 }],
};

export class SeriesNode extends GraphNode {
  /** Each op reads its settings as its formula twin declares them ([[D86]] blankRoles); Stop, End, Ratio and Value are data. */
  static rolesByOp: Record<SeriesOp, Record<string, InputRole>> = {
    range: rolesFrom("RANGE", { start: 0, step: 2 }),
    sequence: rolesFrom("SEQUENCE", { count: 0, cols: 1, start: 2, step: 3 }),
    linspace: rolesFrom("LINSPACE", { start: 0, count: 2 }),
    geometric: rolesFrom("GEOMETRIC", { start: 0, count: 2 }),
    fibonacci: rolesFrom("FIBONACCI", { count: 0 }),
    repeat: rolesFrom("REPEAT", { count: 1 }),
  };
  label: string;
  op: SeriesOp;
  cachedList: number[] | number[][] | SolError | null = [];
  literals: Record<string, number> = {};
  private lastRank: 1 | 2 = 1;
  width = 180;
  height = 248;

  /** The fields the user typed in, so an op switch keeps them even when one equals the old op's default. */
  typedKeys: string[] = [];

  constructor(init?: { label?: string; op?: SeriesOp; typedKeys?: string[] }) {
    super("Series");
    this.label = init?.label ?? "";
    this.op = init?.op ?? "range";
    this.typedKeys = [...(init?.typedKeys ?? [])];
    for (const i of SERIES_SPECS[this.op]) this.addInput(i.key, numIn(i.label));
    this.addOutput("list", listOut("List"));
    this.seedLiterals();
  }

  private seedLiterals(): void {
    for (const i of SERIES_SPECS[this.op]) if (i.def !== undefined) this.literals[i.key] ??= i.def;
  }

  keysDroppedBySwitch(next: SeriesOp): string[] {
    const keep = new Set(SERIES_SPECS[next].map((i) => i.key));
    return SERIES_SPECS[this.op].filter((i) => !keep.has(i.key)).map((i) => i.key);
  }

  setOp(next: SeriesOp): void {
    if (next === this.op) return;
    const before = SERIES_SPECS[this.op];
    // A seeded default was never typed, so it yields to the next op's default (or none); a typed value stays.
    for (const i of before) if (i.def !== undefined && !this.typedKeys.includes(i.key)) delete this.literals[i.key];
    this.op = next;
    const after = SERIES_SPECS[next];
    for (const i of before) if (!after.some((j) => j.key === i.key)) this.removeInput(i.key);
    for (const i of after) {
      const live = this.inputs[i.key];
      if (!live) this.addInput(i.key, numIn(i.label));
      else live.label = i.label;
    }
    // Reset the socket a prior 2-D SEQUENCE may have swapped to a table; reconcileRank swaps it back.
    if (next !== "sequence" && this.outputs.list) {
      this.outputs.list.socket = listSocket;
      this.lastRank = 1;
    }
    this.seedLiterals();
  }

  noteLiteralEdit(key: string, cleared: boolean): void {
    this.typedKeys = cleared ? this.typedKeys.filter((k) => k !== key) : [...new Set([...this.typedKeys, key])];
  }

  currentInputRoles(): Record<string, InputRole> {
    return SeriesNode.rolesByOp[this.op];
  }

  /** The body's answer changed rank: the output socket follows (`nodeOnCore`'s `coreWatch`). */
  static coreWatch = "lastRank";
  coreWatched(): void {
    this.swapRank(this.lastRank);
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { list: number[] | number[][] | SolError | null };
  }

  /** The body sets `lastRank` from its answer's shape; the socket swap runs outside data() in a microtask, on the editor that owns the node, not the one on screen. */
  private swapRank(want: 1 | 2): void {
    queueMicrotask(() => {
      void (async () => {
        const out = this.outputs.list;
        if (!out) return;
        out.socket = want === 2 ? tableSocket : listSocket;
        const editor = getOwningEditor(this.id);
        const view = getOwningView(this.id);
        if (editor?.getNode(this.id)) await retypeOutputCables(editor, view, this.id, "list");
        await view?.rerenderNode(this.id);
      })();
    });
  }
}

// ─── List ops: Length / Index / Sort / Reverse / Slice ─────────────────────────

export class ListLengthNode extends GraphNode {
  label: string;
  cachedResult: number | null = null;
  width = 180;
  height = 120;

  constructor(init?: { label?: string }) {
    super("ListLength");
    this.label = init?.label ?? "LENGTH";
    this.addInput("list", anyListIn("List"));
    this.addOutput("result", numOut("Count"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: number | null };
  }
}

export class ListIndexNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    index: "Rows count from 1. 0, unset or blank takes every row. A wired list of rows picks each one, skipping blanks.",
    column: "Columns count from 1. 0, unset or blank takes every column. A wired list of columns picks each one, skipping blanks.",
    position: "Items count from 1. 0, unset or blank takes the whole list. A wired list of positions picks each item, in that order, skipping blanks.",
    result: "A whole row taken from a frame arrives as a one-row frame. A whole column arrives as a list.",
  };  static inputRoles = rolesFrom("INDEX", { index: 1, position: 1, column: 2 });


  label: string;
  cachedResult: number | SolError | null | CubeCell | FrameValue | CubeValue = null;
  literals: Record<string, number> = {};
  /** A list takes one Position; anything else a Row and a Column. Saved, so a reload rebuilds the sockets its cables need. */
  indexAxes: "rowcol" | "position";
  width = 180;
  height = 190;

  constructor(init?: { label?: string; indexAxes?: "rowcol" | "position" }) {
    super("ListIndex");
    this.label = init?.label ?? "INDEX";
    this.indexAxes = init?.indexAxes === "position" ? "position" : "rowcol";
    this.addInput("list",  trueAnyIn("Array"));
    for (const k of ListIndexNode.axisKeys(this.indexAxes)) this.addInput(k, ListIndexNode.axisInput(k));
    this.addOutput("result", trueAnyOut("Value"));
  }

  static axisKeys(axes: "rowcol" | "position"): string[] { return axes === "position" ? ["position"] : ["index", "column"]; }
  static axisInput(key: string) { return numListIn(key === "position" ? "Position" : key === "index" ? "Row" : "Column"); }

  /** The axes the body worked out from the wired value ([[D85]] columnsStayColumns), null while they stand. */
  axesMove: "rowcol" | "position" | null = null;

  /** The sockets follow `axesMove` (`nodeOnCore`'s `coreWatch`): in a microtask on the owning editor, the departing inputs' cables pruned before they go, the typed number carried across. */
  static coreWatch = "axesMove";
  coreWatched(): void {
    const want = this.axesMove;
    if (want === null || want === this.indexAxes) return;
    const departing = ListIndexNode.axisKeys(this.indexAxes);
    const carried = this.literals[want === "position" ? "index" : "position"];
    queueMicrotask(() => {
      if (this.indexAxes === want) return;
      this.indexAxes = want;
      void (async () => {
        await dropInputCables(this.id, departing);
        for (const k of departing) { if (this.inputs[k]) this.removeInput(k); delete this.literals[k]; }
        for (const k of ListIndexNode.axisKeys(want)) if (!this.inputs[k]) this.addInput(k, ListIndexNode.axisInput(k));
        if (carried !== undefined) this.literals[want === "position" ? "position" : "index"] = carried;
        await getOwningView(this.id)?.rerenderNode(this.id);
      })();
    });
  }

  /** `project` varies the rank, not the family, so the result lands on the combo rung; a frame resolves per column. */
  passthrough(): PassthroughSpec[] {
    return [{
      output: "result",
      inputs: ["list"],
      combine: "single",
      project: (ctx) => ({
        frame: this.frameProjection(ctx),
        cube: this.cubeProjection(ctx),
        tables: this.positionsWired(ctx) ? "trueany" : "combo",
      }),
    }];
  }

  /** Wired positions may be several, so a table's answer could be a value, a list or a table. */
  private positionsWired(ctx: ProjectContext): boolean {
    return ListIndexNode.axisKeys(this.indexAxes).some((k) => ctx.wired(k));
  }

  /** A cube's slices are always cubes, so any blank unwired axis gives a cube; only a single cell is unknowable. */
  private cubeProjection(ctx: ProjectContext): SocketDataType {
    const blank = (key: "index" | "column") =>
      !ctx.wired(key) && (this.literals[key] == null || Math.round(this.literals[key]) === 0);
    return blank("index") || blank("column") ? "cube" : "trueany";
  }

  /** Mirrors data(): a blank or 0 Column is the whole row, a one-row Frame; Column c is that column's family at the combo rung. */
  private frameProjection(ctx: ProjectContext): SocketDataType {
    if (ctx.wired("column")) return "trueany";
    const col = this.literals.column;
    if (col == null || Math.round(col) === 0) return "frame";
    const shape = ctx.shapeOf("list");
    // A dynamic shape grows columns at compute time, so a positional index into it is not trustworthy.
    if (!shape || shape.dynamic) return "trueany";
    const c = shape.columns[Math.trunc(col) - 1]; // 1-based and truncated, as resolveAxes reads it
    if (!c) return "trueany";
    return comboOfFamily(c.type) ?? "trueany";
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: IndexResult };
  }
}

type IndexResult = number | SolError | null | CubeCell | FrameValue | CubeValue;

export type SortDir = "asc" | "desc";

/**
 * SORT and SORTBY on one card, on a list or a table ([[D85]] columnsStayColumns: a list is one row, so sorting its rows
 * leaves it as it is, as in Excel; Columns sorts its items). With no sort key it sorts by its own values at `index`;
 * each added key row is one of SORTBY's by_arrays with its own order.
 */
export class SortNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    list: "A list is one row, so sorting rows leaves it as it is, as in Excel. Switch to Columns to sort a list's items.",
    index: "Which column the rows sort by, or which row the columns sort by. Counts from 1; blank is 1. Sort keys, once added, decide instead.",
    result: "Blank and error cells sort to the end in either direction.",
  };
  static inputRoles = rolesFrom("SORT", { index: 1 });

  passthrough = (): PassthroughSpec[] => [{ output: "result", inputs: ["list"], combine: "single" }];
  label: string;
  order: SortDir;
  byCol: boolean;
  /** Keyed by the key row's id, the suffix of `key${id}`. */
  keyOrder: Record<string, SortDir> = {};
  nextKeyId = 0;
  literals: Record<string, number> = { index: 1 };
  cachedList: unknown = [];
  width = 190;
  height = 228;

  constructor(init?: { label?: string; order?: SortDir; byCol?: boolean; keyOrder?: Record<string, SortDir>; valueKeys?: string[] }) {
    super("Sort");
    this.label = init?.label ?? "List Sort";
    this.order = init?.order ?? "asc";
    this.byCol = init?.byCol ?? false;
    this.addInput("list", anyDataIn("List or table"));
    this.addInput("index", numIn(this.byCol ? "Row" : "Column"));
    for (const id of pairIdsFromKeys(init?.valueKeys?.filter((k) => k.startsWith("key")), "key")) {
      this.addKeyWithId(id);
      const o = init?.keyOrder?.[String(id)];
      if (o) this.keyOrder[String(id)] = o;
    }
    this.addOutput("result", adoptiveDataOut("Sorted"));
  }

  /** The Rows / Columns toggle renames the index socket to what it counts. */
  setByCol(byCol: boolean): void {
    this.byCol = byCol;
    const input = this.inputs.index;
    if (input) input.label = byCol ? "Row" : "Column";
  }

  private addKeyWithId(id: number): void {
    this.addInput(`key${id}`, anyDataIn(`Key ${id + 1}`));
    this.keyOrder[String(id)] ??= "asc";
    this.nextKeyId = Math.max(this.nextKeyId, id + 1);
  }

  valueInputKeys(): string[] {
    return Object.keys(this.inputs).filter((k) => k.startsWith("key"));
  }

  addValueInput(): string {
    const key = `key${this.nextKeyId}`;
    this.addKeyWithId(this.nextKeyId);
    return key;
  }

  removeValueInput(key: string): void {
    this.removeInput(key);
    // keyOrder stays so undoing the removal restores its order; reload prunes it.
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown };
  }
}

export const REVERSE_MODE_META: Record<ShapeMode, { label: string; title: string }> = {
  list: { label: "List", title: "Reverse a list" },
  grid: { label: "Grid", title: "Reverse a table's rows (Down) or each row (Across): numpy flipud and fliplr" },
};

export class ReverseNode extends GraphNode {
  /** The modes the card switches between; the Reference offers them as chips. */
  static modeMeta = REVERSE_MODE_META;
  passthrough = (): PassthroughSpec[] => [{ output: "result", inputs: [this.mode === "grid" ? "grid" : "list"], combine: "single" }];
  label: string;
  mode: ShapeMode;
  byCol = false;
  cachedList: unknown[] = [];
  width = 180;
  height = 120;

  constructor(init?: { label?: string; mode?: ShapeMode; byCol?: boolean }) {
    super("Reverse");
    this.label = init?.label ?? "REVERSE";
    this.mode = init?.mode === "grid" ? "grid" : "list";
    this.byCol = init?.byCol === true;
    this._rebuildSockets();
  }

  // Removes every socket, so callers prune all of this node's cables first (applyShapeMode).
  _rebuildSockets(): void {
    for (const key of Object.keys(this.inputs)) this.removeInput(key);
    for (const key of Object.keys(this.outputs)) this.removeOutput(key);
    this.cachedList = [];
    if (this.mode === "grid") {
      this.addInput("grid", adoptiveTableIn("Grid"));
      this.addOutput("result", adoptiveTableOut("Reversed"));
      return;
    }
    this.addInput("list", adoptiveListIn("List"));
    this.addOutput("result", adoptiveListOut("Reversed"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown[] };
  }
}

export class ShiftNode extends GraphNode {
  static inputRoles = rolesFrom("SHIFT", { by: 1 });
  passthrough = (): PassthroughSpec[] => [{ output: "result", inputs: ["list"], combine: "single" }];
  label: string;
  literals: Record<string, number> = { by: 1 };
  wrap: "blank" | "wrap" = "blank";
  cachedList: unknown[] = [];
  width = 180; height = 150;

  constructor(init?: { label?: string; wrap?: "blank" | "wrap" }) {
    super("Shift");
    this.label = init?.label ?? "Shift";
    if (init?.wrap) this.wrap = init.wrap;
    this.addInput("list", adoptiveListIn("List"));
    this.addInput("by", numIn("By"));
    this.addOutput("result", adoptiveListOut("Shifted"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown[] };
  }
}

export type BinMode = "breaks" | "quantiles";
export const BIN_MODE_OPTIONS: ReadonlyArray<{ value: BinMode; label: string; title: string }> = [
  { value: "breaks",    label: "breaks",    title: "Bin by the wired breakpoints: 0 below the first edge, up to n above the last (numpy digitize, R findInterval)" },
  { value: "quantiles", label: "quantiles", title: "Bin into n equal-count buckets 1..n (dplyr ntile, pandas qcut)" },
];

export class BinNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    breaks: "The bin edges. A value is placed by how many edges it clears: 0 below the first edge, up to n above the last.",
    n: "How many equal-count buckets; the result is the bucket number, 1 to n.",
  };
  label: string;
  mode: BinMode = "breaks";
  literals: Record<string, number> = { n: 4 };
  cachedList: ListCell[] | SolError = [];
  width = 180; height = 180;

  constructor(init?: { label?: string; mode?: BinMode }) {
    super("Bin");
    this.label = init?.label ?? "Bin";
    if (init?.mode) this.mode = init.mode;
    this.addInput("list", listIn("List"));
    if (this.mode === "quantiles") this.addInput("n", numIn("Buckets"));
    else this.addInput("breaks", listIn("Breaks"));
    this.addOutput("result", listOut(this.mode === "quantiles" ? "Bucket" : "Bin index"));
  }

  setMode(next: BinMode): void {
    if (next === this.mode) return;
    this.mode = next;
    if (next === "quantiles") { if (this.inputs.breaks) this.removeInput("breaks"); if (!this.inputs.n) this.addInput("n", numIn("Buckets")); }
    else { if (this.inputs.n) this.removeInput("n"); if (!this.inputs.breaks) this.addInput("breaks", listIn("Breaks")); }
    const out = this.outputs.result;
    if (out) out.label = next === "quantiles" ? "Bucket" : "Bin index";
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[] | SolError };
  }
}

export type { OutlierMethod } from "./listOps";
export const OUTLIER_METHOD_META = {
  z:   { label: "z-score", description: "`|z|` above the threshold (default 3): distance from the mean in sample standard deviations." },
  iqr: { label: "IQR",     description: "Beyond `Q1 − k·IQR` or `Q3 + k·IQR` (default `k = 1.5`): the boxplot whisker rule. R `boxplot.stats`." },
  mad: { label: "MAD",     description: "Modified z-score `0.6745·(x − median)/MAD` above the threshold (default 3.5): the robust Iglewicz–Hoaglin rule." },
} satisfies Record<OutlierMethod, { label: string; description: string }>;

export class OutliersNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    result: "A row per input value: Value (outliers blanked so aggregates skip them, positions hold) and Outlier, TRUE where flagged; blank stays blank.",
    threshold: "Leave unwired for the rule's conventional cutoff: 3 for z, 1.5 for IQR, 3.5 for MAD.",
  };
  label: string;
  method: OutlierMethod = "z";
  literals: Record<string, number> = {};
  cachedResult: FrameValue | null = null;
  width = 190; height = 200;

  constructor(init?: { label?: string; method?: OutlierMethod }) {
    super("Outliers");
    this.label = init?.label ?? "Outliers";
    if (init?.method) this.method = init.method;
    this.addInput("list", listIn("List"));
    this.addInput("threshold", numIn("Threshold"));
    this.addOutput("result", frameOut("Result"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: FrameValue | null };
  }
}

export class CombinationsNode extends GraphNode {
  static inputRoles = rolesFrom("COMBINATIONS", { k: 1 });
  static socketDocs: Record<string, string> = {
    result: "One row per combination (or permutation). Empty when k is larger than the list.",
  };
  label: string;
  literals: Record<string, number> = { k: 2 };
  mode: "combinations" | "permutations" = "combinations";
  cachedResult: ListCell[][] | SolError | null = null;
  width = 200; height = 210;

  constructor(init?: { label?: string; mode?: "combinations" | "permutations" }) {
    super("Combinations");
    this.label = init?.label ?? "Combinations";
    if (init?.mode) this.mode = init.mode;
    this.addInput("list", listIn("List"));
    this.addInput("k", numIn("Choose k"));
    this.addOutput("result", tableOut("Rows"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[][] | SolError | null };
  }
}

export class EwmaNode extends GraphNode {
  static inputRoles = rolesFrom("EWMA", { alpha: 1 });
  static socketDocs: Record<string, string> = {
    alpha: "Smoothing factor 0–1: higher tracks recent values closely, lower smooths harder.",
  };
  label: string;
  literals: Record<string, number> = { alpha: 0.3 };
  cachedList: ListCell[] | SolError = [];
  width = 180; height = 150;

  constructor(init?: { label?: string }) {
    super("Ewma");
    this.label = init?.label ?? "EWMA";
    this.addInput("list", listIn("List"));
    this.addInput("alpha", numIn("Alpha"));
    this.addOutput("result", listOut("Smoothed"));
  }

  formatCarry(): FormatCarrySpec[] {
    return [{ output: "result", inputs: ["list"] }];
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[] | SolError };
  }
}

export type ConvolveForm = "full" | "same" | "valid";
export const CONVOLVE_FORM_META: Record<ConvolveForm, { label: string; title: string }> = {
  full:  { label: "Full",  title: "Every overlap: one longer than A and B together, along each axis" },
  same:  { label: "Same",  title: "The middle of the full answer, the size of A" },
  valid: { label: "Valid", title: "Only where one input fits wholly inside the other" },
};
export const CONVOLVE_MODE_META: Record<ShapeMode, { label: string; title: string }> = {
  list: { label: "List", title: "Convolve two lists" },
  grid: { label: "Grid", title: "Slide a kernel grid over a table of numbers" },
};

export class ConvolveNode extends GraphNode {
  /** The modes the card switches between; the Reference offers them as chips. */
  static modeMeta = CONVOLVE_MODE_META;
  static socketDocs: Record<string, string> = {
    a: "A blank counts as 0.",
    b: "The weights slid along A. On a grid, a small table: a 3 × 3 of 1/9 is a box blur, 1, 0, −1 across a row finds edges.",
  };
  label: string;
  mode: ShapeMode;
  form: ConvolveForm;
  cachedList: ListCell[] | ListCell[][] | SolError = [];
  width = 180; height = 150;

  constructor(init?: { label?: string; mode?: ShapeMode; form?: ConvolveForm }) {
    super("Convolve");
    this.label = init?.label ?? "Convolve";
    this.mode = init?.mode === "grid" ? "grid" : "list";
    this.form = init?.form && init.form in CONVOLVE_FORM_META ? init.form : "full";
    this._rebuildSockets();
  }

  // Removes every socket, so callers prune all of this node's cables first (applyShapeMode).
  _rebuildSockets(): void {
    for (const key of Object.keys(this.inputs)) this.removeInput(key);
    for (const key of Object.keys(this.outputs)) this.removeOutput(key);
    this.cachedList = [];
    const grid = this.mode === "grid";
    this.addInput("a", grid ? tableIn("Grid") : listIn("A"));
    this.addInput("b", grid ? tableIn("Kernel") : listIn("B"));
    this.addOutput("result", grid ? tableOut("A ∗ B") : listOut("A ∗ B"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[] | ListCell[][] | SolError };
  }
}

export class CrossNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    result: "The vector perpendicular to both inputs. Each operand must be three numbers.",
  };
  label: string;
  cachedList: ListCell[] | SolError = [];
  width = 180; height = 150;

  constructor(init?: { label?: string }) {
    super("Cross");
    this.label = init?.label ?? "Cross Product";
    this.addInput("a", listIn("A"));
    this.addInput("b", listIn("B"));
    this.addOutput("result", listOut("A × B"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[] | SolError };
  }
}

export class PolyfitNode extends GraphNode {
  static inputRoles = rolesFrom("POLYFIT", { degree: 2 });
  static socketDocs: Record<string, string> = {
    result: "The fitted y value at each input x: the least-squares polynomial of the chosen degree, evaluated back over the data.",
  };
  label: string;
  literals: Record<string, number> = { degree: 2 };
  cachedList: ListCell[] | SolError = [];
  width = 200; height = 180;

  constructor(init?: { label?: string }) {
    super("Polyfit");
    this.label = init?.label ?? "Poly Fit";
    this.addInput("x", listIn("x"));
    this.addInput("y", listIn("y"));
    this.addInput("degree", numIn("Degree"));
    this.addOutput("result", listOut("Fitted y"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[] | SolError };
  }
}

export const TRAPZ_MODE_META: Record<ShapeMode, { label: string; title: string }> = {
  list: { label: "List", title: "The area under a curve through the points" },
  grid: { label: "Grid", title: "The volume under a surface given as a table of heights" },
};

export class TrapzNode extends GraphNode {
  /** The modes the card switches between; the Reference offers them as chips. */
  static modeMeta = TRAPZ_MODE_META;
  static inputRoles = rolesFrom("TRAPZ", { dx: 1, dy: 2 });
  static socketDocs: Record<string, string> = {
    list: "Every value must be a number: a gap is #VALUE!, never skipped.",
    grid: "Every cell must be a number: a gap is #VALUE!, never skipped.",
    result: "The area under the piecewise-linear curve through the points, at uniform spacing dx. On a grid, the volume under the surface: across each row at dx, then down the rows at dy.",
    dx: "The spacing between neighboring points; on a grid, between columns.",
    dy: "The spacing between one row and the next.",
  };
  label: string;
  mode: ShapeMode;
  literals: Record<string, number> = { dx: 1 };
  cachedResult: number | ListCell | null = null;
  width = 180; height = 150;

  constructor(init?: { label?: string; mode?: ShapeMode }) {
    super("Trapz");
    this.label = init?.label ?? "Integrate";
    this.mode = init?.mode === "grid" ? "grid" : "list";
    this._rebuildSockets();
  }

  // Removes every socket, so callers prune all of this node's cables first (applyShapeMode).
  _rebuildSockets(): void {
    for (const key of Object.keys(this.inputs)) this.removeInput(key);
    for (const key of Object.keys(this.outputs)) this.removeOutput(key);
    this.cachedResult = null;
    if (this.mode === "grid") {
      this.literals.dy ??= 1;
      this.addInput("grid", tableIn("Grid"));
      this.addInput("dx", numIn("dx"));
      this.addInput("dy", numIn("dy"));
      this.addOutput("result", numOut("Volume"));
      return;
    }
    this.addInput("list", listIn("List"));
    this.addInput("dx", numIn("dx"));
    this.addOutput("result", numOut("Area"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: number | ListCell | null };
  }
}

export class RleNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    result: "Two columns: each consecutive run's value and its length. R rle.",
  };
  label: string;
  cachedResult: ListCell[][] | null = null;
  width = 180; height = 150;

  constructor(init?: { label?: string }) {
    super("Rle");
    this.label = init?.label ?? "Run Lengths";
    this.addInput("list", listIn("List"));
    this.addOutput("result", tableOut("value, count"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[][] | null };
  }
}

export class SliceNode extends GraphNode {
  static inputRoles = rolesFrom("SLICE", { start: 1, end: 2 });
  static socketDocs: Record<string, string> = {
    end: "The element at End is included. Left unset, the slice runs to the end of the list.",
  };

  passthrough = (): PassthroughSpec[] => [{ output: "result", inputs: ["list"], combine: "single" }];
  label: string;
  cachedList: unknown[] | null = [];
  literals: Record<string, number> = { start: 1 };
  width = 180;
  height = 200;

  constructor(init?: { label?: string }) {
    super("Slice");
    this.label = init?.label ?? "SLICE";
    this.addInput("list",  adoptiveListIn("List"));
    this.addInput("start", numIn("Start"));
    this.addInput("end",   numIn("End"));
    this.addOutput("result", adoptiveListOut("Slice"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown[] | SolError };
  }
}

// ─── Filter ───────────────────────────────────────────────────────────────────

export type { FilterCombine } from "../frameOps";
import type { FilterCombine } from "../frameOps";

export class FilterNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    list: "A list keeps or drops its items. A table keeps or drops its rows, tested on one column.",
    column: "Which column of the table the conditions test. Counts from 1; blank is 1.",
    result: "With no completed condition the whole list or table passes through unchanged.",
  };
  static inputRoles = { column: setting(1) };

  label: string;
  combine: FilterCombine;
  /** Keyed by the row id, the suffix of `value${id}`. */
  condConfig: Record<string, FilterCondConfig> = {};
  stringLiterals: Record<string, string> = {};
  nextCondId = 0;
  literals: Record<string, number> = {};
  cachedResult: unknown = null;
  cachedDropped: unknown[] | null = null;
  width = 200;
  height = 240;

  constructor(init?: {
    label?: string;
    combine?: FilterCombine;
    condConfig?: Record<string, FilterCondConfig>;
    valueKeys?: string[];
  }) {
    super("Filter");
    this.label = init?.label ?? "List Filter";
    this.combine = init?.combine ?? "and";
    this.addInput("list", anyDataIn("List or table"));
    // The Column socket is saved among the live keys, so a reload rebuilds it before its cable lands.
    if (init?.valueKeys?.includes("column")) this.addInput("column", numIn("Column"));
    const ids = pairIdsFromKeys(init?.valueKeys?.filter((k) => k.startsWith("value")), "value");
    if (ids.length) {
      for (const id of ids) this.addCondWithId(id);
      for (const id of ids) {
        const cfg = init?.condConfig?.[String(id)];
        if (cfg) this.condConfig[String(id)] = { ...cfg };
      }
    } else {
      this.addValueInput();
    }
    this.addOutput("result", adoptiveDataOut("Kept"));
    this.addOutput("dropped", adoptiveDataOut("Dropped"));
  }

  passthrough = (): PassthroughSpec[] => [
    { output: "result", inputs: ["list"], combine: "single" },
    { output: "dropped", inputs: ["list"], combine: "single" },
  ];

  private addCondWithId(id: number): void {
    this.addInput(`value${id}`, anyIn(`Value ${id + 1}`));
    if (!this.condConfig[String(id)]) this.condConfig[String(id)] = { op: "eq" };
    this.nextCondId = Math.max(this.nextCondId, id + 1);
  }

  valueInputKeys(): string[] {
    return Object.keys(this.inputs).filter((k) => k.startsWith("value"));
  }

  /** Which way the body says the Column socket goes, null while it stands: it shows while a table is wired. */
  columnMove: "add" | "drop" | null = null;

  /** The Column socket follows `columnMove` (`nodeOnCore`'s `coreWatch`), its cables pruned before it leaves. */
  static coreWatch = "columnMove";
  coreWatched(): void {
    if (this.columnMove === null) return;
    const want = this.columnMove === "add";
    if (want === !!this.inputs.column) return;
    queueMicrotask(() => {
      void (async () => {
        if (want === !!this.inputs.column) return;
        if (want) this.addInput("column", numIn("Column"));
        else { await dropInputCables(this.id, ["column"]); this.removeInput("column"); delete this.literals.column; }
        await getOwningView(this.id)?.rerenderNode(this.id);
      })();
    });
  }

  addValueInput(): string {
    const key = `value${this.nextCondId}`;
    this.addCondWithId(this.nextCondId);
    return key;
  }

  removeValueInput(key: string): void {
    this.removeInput(key);
    delete this.stringLiterals[key];
    // condConfig stays so undoing the removal restores its op; reload prunes it.
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown; dropped: unknown[] | null };
  }
}

// ─── SUMIFS / COUNTIFS / AVERAGEIFS / MINIFS / MAXIFS ─────────────────────────

export type CondAggOp = "sumifs" | "countifs" | "averageifs" | "minifs" | "maxifs";

export const COND_AGG_OP_META = {
  sumifs:     { label: "SUMIFS",     description: "Sums the Values column over rows where every criteria row passes. Excel: `SUMIFS` / `SUMIF`." },
  countifs:   { label: "COUNTIFS",   description: "Counts rows where every criteria row passes (needs no Values column). Excel: `COUNTIFS` / `COUNTIF`." },
  averageifs: { label: "AVERAGEIFS", description: "Averages the Values column where every criteria row passes. Returns `#DIV/0!` when nothing matches, like Excel. Excel: `AVERAGEIFS` / `AVERAGEIF`." },
  minifs:     { label: "MINIFS",     description: "Smallest Values-column cell where every criteria row passes. Returns `0` when nothing matches, like Excel. Excel: `MINIFS`." },
  maxifs:     { label: "MAXIFS",     description: "Largest Values-column cell where every criteria row passes. Returns `0` when nothing matches, like Excel. Excel: `MAXIFS`." },
} satisfies Record<CondAggOp, { label: string; description: string }>;

export class SumIfsNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    values: "Names the column to aggregate. COUNTIFS counts rows and ignores it.",
  };

  label: string;
  op: CondAggOp;
  match: "all" | "any" = "all";
  /** Keyed by the pair id, the suffix of `column${id}`. */
  condConfig: Record<string, FilterCondConfig> = {};
  stringLiterals: Record<string, string> = {};
  nextPairId = 0;
  readonly pairLabels: [string, string] = ["Column", "Value"];
  cachedResult: number | UnitCell | SolError | null = null;
  /** The Values column's format, which a total, average, least or most keeps ([[C118]] formatTravelsWithValue). */
  cachedFormat: FormatAnnotation | null = null;
  width = 210;
  height = 280;

  noWidenInputs: ReadonlySet<string> = new Set(["frame"]);

  constructor(init?: {
    label?: string; op?: CondAggOp; match?: "all" | "any";
    condConfig?: Record<string, FilterCondConfig>; valueKeys?: string[];
  }) {
    super("SumIfs");
    this.op = init?.op ?? "sumifs";
    if (init?.match === "all" || init?.match === "any") this.match = init.match;
    this.label = init?.label ?? "";
    this.addInput("frame", cubeAdoptIn("Table / Cube"));
    this.addInput("values", strIn("Values column"));
    const ids = pairIdsFromKeys(init?.valueKeys, "column");
    if (ids.length) {
      for (const id of ids) this.addPairWithId(id);
      for (const id of ids) {
        const cfg = init?.condConfig?.[String(id)];
        if (cfg) this.condConfig[String(id)] = { ...cfg };
      }
    } else {
      this.addValuePair();
    }
    this.addOutput("result", SumIfsNode.outputFor(this.op));
  }

  /** MIN, MAX and AVERAGE of dates are dates, so their result takes the Values column's family ([[C137]] datesNeverSerials). */
  static keepsDates(op: CondAggOp): boolean { return op === "minifs" || op === "maxifs" || op === "averageifs"; }
  static outputFor(op: CondAggOp) { return SumIfsNode.keepsDates(op) ? trueAnyOut("Result") : numOut("Result"); }


  /** Swaps the result between a number and the Values column's family; true when the output changed. */
  setOp(next: CondAggOp): boolean {
    const changed = SumIfsNode.keepsDates(next) !== SumIfsNode.keepsDates(this.op);
    this.op = next;
    if (changed) this.outputs.result!.socket = SumIfsNode.outputFor(next).socket;
    return changed;
  }

  /** The Values column's family where the frame's shape names it, else the values it carried. */
  passthrough(): PassthroughSpec[] {
    if (!SumIfsNode.keepsDates(this.op)) return [];
    return [{
      output: "result",
      inputs: ["frame"],
      combine: "single",
      project: (ctx) => {
        const name = ctx.wired("values") ? "" : (this.stringLiterals.values ?? "").trim();
        const shape = name ? ctx.shapeOf("frame") : null;
        const col = shape && !shape.dynamic ? shape.columns.find((c) => c.name === name) : undefined;
        const fam: SocketDataType = col ? typeAtRank(col.type as SocketDataType, 0) ?? "trueany" : "trueany";
        return { frame: fam, cube: "trueany", tables: "trueany" };
      },
    }];
  }

  private addPairWithId(id: number): void {
    this.addInput(`column${id}`, strIn(`Column ${id + 1}`));
    this.addInput(`value${id}`, anyIn(`Value ${id + 1}`));
    if (!this.condConfig[String(id)]) this.condConfig[String(id)] = { op: "eq" };
    this.nextPairId = Math.max(this.nextPairId, id + 1);
  }

  valuePairKeys(): Array<[string, string]> {
    return Object.keys(this.inputs)
      .filter((k) => k.startsWith("column"))
      .map((k) => { const id = k.slice(6); return [`column${id}`, `value${id}`] as [string, string]; });
  }

  addValuePair(): void {
    this.addPairWithId(this.nextPairId);
  }

  removeValuePair(colKey: string): void {
    const id = colKey.slice(6);
    this.removeInput(`column${id}`);
    this.removeInput(`value${id}`);
    delete this.stringLiterals[`column${id}`];
    delete this.stringLiterals[`value${id}`];
  }

  columnPickers(): ColumnPickerSpec[] {
    return [{ key: "values", frameInput: "frame" }, ...this.valuePairKeys().map(([key]) => ({ key, frameInput: "frame" }))];
  }

  annotationFor(outKey: string): FormatAnnotation | undefined {
    return outKey === "result" ? this.cachedFormat ?? undefined : undefined;
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: number | UnitCell | SolError | null };
  }
}

// ─── Array operation nodes ────────────────────────────────────────────────────

/** UNIQUE on a list or a table ([[D85]] columnsStayColumns: a list is one row, so its rows are already unique; Columns dedupes its items). */
export class UniqueNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    list: "A list is one row, so its rows are already unique, as in Excel. Switch to Columns to remove a list's repeated items.",
  };

  passthrough = (): PassthroughSpec[] => [{ output: "result", inputs: ["list"], combine: "single" }];
  label: string;
  byCol: boolean;
  exactlyOnce: boolean;
  cachedList: unknown = [];
  width = 190;
  height = 150;

  constructor(init?: { label?: string; byCol?: boolean; exactlyOnce?: boolean }) {
    super("Unique");
    this.label = init?.label ?? "UNIQUE";
    this.byCol = init?.byCol ?? false;
    this.exactlyOnce = init?.exactlyOnce ?? false;
    this.addInput("list",   anyDataIn("List or table"));
    this.addOutput("result", adoptiveDataOut("Unique"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown };
  }
}

export type SetOp = "union" | "intersect" | "difference" | "symdiff";

// `fx` is declared per op because the bare label does not despace to the SET* name ([[C51]] formulaNaming).
export const SET_OP_META: Record<SetOp, { label: string; description: string; fx: string; tex: string; plain: string }> = {
  union:      { label: "Union",                fx: "SETUNION",      description: "In A or B",         tex: "A \\cup B",                plain: "A ∪ B" },
  intersect:  { label: "Intersection",         fx: "SETINTERSECT",  description: "In both",           tex: "A \\cap B",                plain: "A ∩ B" },
  difference: { label: "Difference",           fx: "SETDIFFERENCE", description: "In A, not B",       tex: "A \\setminus B",           plain: "A ∖ B" },
  symdiff:    { label: "Symmetric difference", fx: "SETSYMDIFF",    description: "In exactly one",    tex: "A \\mathbin{\\triangle} B", plain: "A △ B" },
};

// ─── Is In ────────────────────────────────────────────────────────────────────
type LogicalAnswer = boolean | SolError | null;
export class IsInNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    result: "One answer for a single value, a list of them for a list. A blank cell in Values yields a blank entry rather than FALSE. Blank cells in Set are never members.",
  };

  label: string;
  cachedResult: LogicalAnswer | LogicalAnswer[] = null;
  width = 180;
  height = 170;

  constructor(init?: { label?: string }) {
    super("IsIn");
    this.label = init?.label ?? "Is In";
    this.addInput("a", anyComboIn("Values"));
    this.addInput("b", anyListIn("Set"));
    this.addOutput("result", logicalComboOut("Result"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: LogicalAnswer | LogicalAnswer[] };
  }
}

// ─── Tally ────────────────────────────────────────────────────────────────────
export class TallyNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    frame: "Distinct values appear in first-seen order. Blank and error cells are not counted.",
  };

  label: string;
  cachedResult: FrameValue | null = null;
  width = 200;
  height = 200;

  constructor(init?: { label?: string }) {
    super("Tally");
    this.label = init?.label ?? "Tally";
    this.addInput("list", anyListIn("List"));
    this.addOutput("frame", frameOut("Counts"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { frame: FrameValue | null };
  }
}

export type SetRelation = "equal" | "subset" | "superset" | "disjoint";

export const SET_RELATION_META: Record<SetRelation, { label: string; description: string; fx: string; tex: string; plain: string }> = {
  equal:    { label: "Equal",    fx: "SETEQUAL",    description: "Same set",      tex: "A = B",                    plain: "A = B" },
  subset:   { label: "Subset",   fx: "SETSUBSET",   description: "A within B",    tex: "A \\subseteq B",           plain: "A ⊆ B" },
  superset: { label: "Superset", fx: "SETSUPERSET", description: "A contains B",  tex: "A \\supseteq B",           plain: "A ⊇ B" },
  disjoint: { label: "Disjoint", fx: "SETDISJOINT", description: "No overlap",    tex: "A \\cap B = \\varnothing", plain: "A ∩ B = ∅" },
};

export type SetOpAll = SetOp | SetRelation;

const SET_RELATION_OPS: ReadonlySet<SetOpAll> = new Set<SetOpAll>(["equal", "subset", "superset", "disjoint"]);
export function isSetRelationOp(op: SetOpAll): op is SetRelation { return SET_RELATION_OPS.has(op); }

export const SET_META: Record<SetOpAll, { label: string; description: string; fx: string; tex: string; plain: string; group: string }> = {
  ...(Object.fromEntries((Object.keys(SET_OP_META) as SetOp[]).map((op) => [op, { ...SET_OP_META[op], group: "Operation" }]))),
  ...(Object.fromEntries((Object.keys(SET_RELATION_META) as SetRelation[]).map((op) => [op, { ...SET_RELATION_META[op], group: "Relation" }]))),
} as Record<SetOpAll, { label: string; description: string; fx: string; tex: string; plain: string; group: string }>;

export class SetsNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    result: "An operation gives a list where duplicates collapse to the first occurrence; a relation gives TRUE or FALSE. Blank cells are never members.",
  };

  passthrough = (): PassthroughSpec[] =>
    isSetRelationOp(this.op) ? [] : [{ output: "result", inputs: ["a", "b"], combine: "agree" }];
  label: string;
  op: SetOpAll;
  cachedList: unknown[] = [];
  cachedRelation: Tri = null;
  width = 180;
  height = 200;

  constructor(init?: { label?: string; op?: SetOpAll }) {
    super("Sets");
    this.label = init?.label ?? "";
    this.op = init?.op ?? "difference";
    this.addInput("a", anyListIn("A"));
    this.addInput("b", anyListIn("B"));
    this.addOutput("result", isSetRelationOp(this.op) ? logicalOut("Result") : adoptiveListOut("Result"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown };
  }
}

export class ConcatListsNode extends GraphNode {
  passthrough = (): PassthroughSpec[] => [{ output: "result", inputs: this.valueInputKeys(), combine: "agree" }];
  label: string;
  cachedList: unknown[] = [];
  nextInputId = 0;
  width = 180;
  height = 210;

  constructor(init?: { label?: string; valueKeys?: string[] }) {
    super("ConcatLists");
    this.label = init?.label ?? "Concat Lists";
    const vKeys = (init?.valueKeys ?? []).filter((k) => k.startsWith("l"));
    if (vKeys.length) for (const k of vKeys) this.addInputWithKey(k);
    else for (let i = 0; i < 2; i++) this.addValueInput();
    this.addOutput("result", adoptiveListOut("Combined"));
  }

  private addInputWithKey(key: string): void {
    this.addInput(key, anyListIn("List"));
    const n = parseInt(key.replace(/^l/, ""), 10);
    if (Number.isFinite(n)) this.nextInputId = Math.max(this.nextInputId, n + 1);
  }

  /** Insertion order is concatenation order. */
  valueInputKeys(): string[] {
    return Object.keys(this.inputs).filter((k) => k.startsWith("l"));
  }

  addValueInput(): string {
    const key = `l${this.nextInputId}`;
    this.addInputWithKey(key);
    return key;
  }

  removeValueInput(key: string): void {
    this.removeInput(key);
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown[] };
  }
}

export type { RunningOp } from "./listOps";

export const RUNNING_OP_META = {
  sum:     { label: "SUM",     description: "The running total: each element is the sum of its window." },
  avg:     { label: "AVERAGE", description: "The moving average: each element is the mean of its window." },
  min:     { label: "MIN",     description: "Smallest value in each window." },
  max:     { label: "MAX",     description: "Largest value in each window." },
  median:  { label: "MEDIAN",  description: "Middle value of each window." },
  product: { label: "PRODUCT", description: "Product of each window." },
  stdev:   { label: "STDEV",   description: "Sample standard deviation of each window. Divides by `n−1`." },
} satisfies Record<RunningOp, { label: string; description: string }>;

export class RunningNode extends GraphNode {
  static inputRoles = rolesFrom("RUNNING", { window: 2 });
  static socketDocs: Record<string, string> = {
    window: "0 (the default) is cumulative from the start through this element. 1 or more slides: the last N elements ending here, running short at the start.",
  };

  /** Receives UnitCell tags intact: RUNNING adds mixed units by their dimension, not their shown numbers. */
  unitAware = true;
  label: string;
  agg: RunningOp;
  cachedList: (ListCell | UnitCell)[] | null = [];
  literals: Record<string, number> = { window: 0 };
  width = 180;
  height = 218;

  constructor(init?: { label?: string; agg?: RunningOp }) {
    super("Running");
    this.label = init?.label ?? "Running";
    this.agg = init?.agg ?? "sum";
    this.addInput("list", listIn("List"));
    this.addInput("window", numIn("Window"));
    this.addOutput("result", listOut("Result"));
  }

  formatCarry(): FormatCarrySpec[] {
    const probe: Dim = { length: 1 };
    if (!dimEqual(aggregateResultDim(this.agg, probe, 2), probe)) return [];
    return [{ output: "result", inputs: ["list"], ...(DATE_READING_OPS.has(this.agg) ? {} : { notDate: true as const }) }];
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: (ListCell | UnitCell)[] | SolError };
  }
}

export type DiffOp = "delta" | "percent" | "gradient" | "laplacian";
const DIFF_OUTPUT_LABEL: Record<DiffOp, string> = { delta: "Differences", percent: "Change", gradient: "Gradient", laplacian: "Laplacian" };
/** `label` is the toggle's glyph; `name` the op's row in search. */
export const DIFF_OP_META: Record<DiffOp, { label: string; name: string; fx: string; keywords: string; title: string }> = {
  delta:    { label: "Δ", name: "Differences",     fx: "DIFF",      keywords: "diff delta change numpy diff", title: "Absolute difference: list[i] − list[i−1]" },
  percent:  { label: "%", name: "Percent Changes", fx: "PCTCHANGE", keywords: "pct_change percent growth rate return", title: "Percent change: (list[i] − list[i−1]) / list[i−1] (pandas pct_change)" },
  gradient: { label: "∇", name: "Gradient",       fx: "GRADIENT",  keywords: "gradient slope derivative numpy gradient", title: "Gradient: central-difference slope at each point, same length as the input (numpy.gradient)" },
  laplacian: { label: "∇²", name: "Laplacian",    fx: "LAPLACIAN", keywords: "laplacian laplace del2 curvature second derivative scipy ndimage laplace", title: "Laplacian: the second differences summed over both axes, curvature at each point, edges reflected (scipy ndimage.laplace)" },
};
export const DIFF_MODE_META: Record<ShapeMode, { label: string; title: string }> = {
  list: { label: "List", title: "Changes along a list" },
  grid: { label: "Grid", title: "Changes along one axis of a table of numbers" },
};
export const DIFF_AXIS_META: Record<"down" | "across", { label: string; title: string }> = {
  down:   { label: "Down",   title: "From each row to the next, down every column (numpy axis 0)" },
  across: { label: "Across", title: "From each column to the next, along every row (numpy axis 1)" },
};

export class DiffNode extends GraphNode {
  /** The modes the card switches between; the Reference offers them as chips. */
  static modeMeta = DIFF_MODE_META;
  static socketDocs: Record<string, string> = {
    result: "Δ and % are one element shorter (change from the element before); ∇ and ∇² are the same length. On a grid, Δ and % are one row or column shorter along the chosen axis, and ∇² takes both axes at once.",
    grid: "A table of numbers. Down and Across ∇ grids are a Vector Field's two components.",
  };

  label: string;
  op: DiffOp = "delta";
  mode: ShapeMode;
  byCol = false;
  cachedList: ListCell[] | ListCell[][] | SolError = [];
  width = 180;
  height = 150;

  constructor(init?: { label?: string; op?: DiffOp; mode?: ShapeMode; byCol?: boolean }) {
    super("Diff");
    this.label = init?.label ?? "DIFF";
    if (init?.op && init.op in DIFF_OP_META) this.op = init.op;
    this.mode = init?.mode === "grid" ? "grid" : "list";
    this.byCol = init?.byCol === true;
    this._rebuildSockets();
  }

  // Removes every socket, so callers prune all of this node's cables first (applyShapeMode).
  _rebuildSockets(): void {
    for (const key of Object.keys(this.inputs)) this.removeInput(key);
    for (const key of Object.keys(this.outputs)) this.removeOutput(key);
    this.cachedList = [];
    const grid = this.mode === "grid";
    this.addInput(grid ? "grid" : "list", grid ? tableIn("Grid") : listIn("List"));
    this.addOutput("result", grid ? tableOut(DIFF_OUTPUT_LABEL[this.op]) : listOut(DIFF_OUTPUT_LABEL[this.op]));
  }

  setOp(next: DiffOp): void {
    this.op = next;
    const out = this.outputs.result;
    if (out) out.label = DIFF_OUTPUT_LABEL[next];
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[] | ListCell[][] | SolError };
  }
}

import type { ArgMinMaxOp } from "./listOps";
export type { ArgMinMaxOp } from "./listOps";

export const ARG_MIN_MAX_OP_META = {
  argmax: { label: "ARGMAX", description: "1-based position of the maximum value" },
  argmin: { label: "ARGMIN", description: "1-based position of the minimum value" },
  argsort:      { label: "ARGSORT",      description: "1-based positions that would sort the list ascending; reorder a parallel list by them. `numpy.argsort`, R `order`." },
  argsort_desc: { label: "ARGSORT DESC", description: "1-based positions that would sort the list descending. `numpy.argsort(-x)`, R `order` with `decreasing = TRUE`." },
  which:        { label: "WHICH",        description: "1-based positions of the `TRUE` cells of a logical list. R `which`, `numpy.flatnonzero`. Excel: `FILTER(SEQUENCE(n), cond)`." },
} satisfies Record<ArgMinMaxOp, { label: string; description: string }>;

export class ArgMinMaxNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    result: "1-based, like MATCH. Blank and error cells never win and sort to the end.",
  };
  label: string;
  op: ArgMinMaxOp;
  cachedResult: number | number[] | SolError | null = null;
  stringLiterals: Record<string, string> = {};
  width = 180;
  height = 160;

  constructor(init?: { label?: string; op?: ArgMinMaxOp }) {
    super("ArgMinMax");
    this.label = init?.label ?? "";
    this.op = init?.op ?? "argmax";
    this.addInput("list", ArgMinMaxNode.inputFor(this.op));
    this.addOutput("result", ArgMinMaxNode.outputFor(this.op));
  }

  static inputFor(op: ArgMinMaxOp) { return op === "which" ? logicalListIn("Flags") : listIn("List"); }
  static outputFor(op: ArgMinMaxOp) { return ARG_LIST_OPS.has(op) ? numListOut("Positions") : numOut("Position"); }

  /** Retypes in place and fires no connection event, so the caller prunes the input's cables before and retypes the output's after. */
  setOp(next: ArgMinMaxOp): { inputChanged: boolean; outputChanged: boolean } {
    const inputChanged = (next === "which") !== (this.op === "which");
    const outputChanged = ARG_LIST_OPS.has(next) !== ARG_LIST_OPS.has(this.op);
    if (next === this.op) return { inputChanged: false, outputChanged: false };
    this.op = next;
    if (inputChanged) { const spec = ArgMinMaxNode.inputFor(next); this.inputs.list!.socket = spec.socket; this.inputs.list!.label = spec.label; }
    if (outputChanged) { const spec = ArgMinMaxNode.outputFor(next); this.outputs.result!.socket = spec.socket; this.outputs.result!.label = spec.label; }
    return { inputChanged, outputChanged };
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: number | number[] | SolError | null };
  }
}

export class ContainsNode extends GraphNode {
  label: string;
  cachedResult: boolean | null = null;
  stringLiterals: Record<string, string> = {};
  literalKinds: Record<string, KeyedKind> = {};
  width = 180;
  height = 160;

  constructor(init?: { label?: string }) {
    super("Contains");
    this.label = init?.label ?? "CONTAINS";
    this.addInput("list",  anyListIn("List"));
    this.addInput("value", anyIn("Value"));
    this.addOutput("result", logicalOut("Found"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: boolean | null };
  }
}

// ─── Normalize ────────────────────────────────────────────────────────────────
export type NormalizeMode = "minmax" | "zscore";
const NORMALIZE_OUTPUT_LABEL: Record<NormalizeMode, string> = { minmax: "0–1", zscore: "z-scores" };

export class NormalizeNode extends GraphNode {
  label: string;
  mode: NormalizeMode = "minmax";
  cachedList: ListCell[] | SolError = [];
  width = 180; height = 150;

  constructor(init?: { label?: string; mode?: NormalizeMode }) {
    super("Normalize");
    this.label = init?.label ?? "Normalize";
    if (init?.mode) this.mode = init.mode;
    this.addInput("list",    listIn("List"));
    this.addOutput("result", listOut(NORMALIZE_OUTPUT_LABEL[this.mode]));
  }

  setMode(next: NormalizeMode): void {
    this.mode = next;
    const out = this.outputs.result;
    if (out) out.label = NORMALIZE_OUTPUT_LABEL[next];
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[] | SolError };
  }
}

// ─── Shuffle ──────────────────────────────────────────────────────────────────
export type ShuffleOp = "shuffle" | "sample";

export const SHUFFLE_OP_META: Record<ShuffleOp, { label: string; fx: string; keywords: string }> = {
  shuffle: { label: "Shuffle", fx: "SHUFFLE", keywords: "shuffle reorder permutation each once without replacement" },
  sample:  { label: "Sample",  fx: "RANDSAMPLE", keywords: "sample draw pick with replacement bootstrap choice randsample" },
};

export class ShuffleNode extends GraphNode {
  /** Count reads as RANDSAMPLE declares it: blank is the list's length ([[D86]] blankRoles). */
  static inputRoles = rolesFrom("RANDSAMPLE", { count: 1 });
  static socketDocs: Record<string, string> = {
    result: "The order, or the draws, hold until a recalculation. Changed values flow through without reshuffling.",
    weights: "Optional, one per item. Shuffle: higher weight tends to land earlier, a weighted draw without replacement. Sample: an item is drawn in proportion to its weight.",
    count: "Only Sample reads this: how many draws. Blank draws as many as the list holds.",
  };

  passthrough = (): PassthroughSpec[] => [{ output: "result", inputs: ["list"], combine: "single" }];
  label: string;
  op: ShuffleOp;
  cachedList: unknown[] = [];
  literals: Record<string, number> = {};
  width = 180; height = 150;

  constructor(init?: { label?: string; op?: ShuffleOp }) {
    super("Shuffle");
    this.label = init?.label ?? "Shuffle";
    this.op = init?.op ?? "shuffle";
    this.addInput("list",    adoptiveListIn("List"));
    this.addInput("count",   numIn("Count"));
    this.addInput("weights", numListIn("Weights"));
    this.addOutput("result", adoptiveListOut("Result"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown[] | SolError };
  }
}

// ─── NthElement ───────────────────────────────────────────────────────────────
export class NthElementNode extends GraphNode {
  static inputRoles = rolesFrom("NTHELEMENT", { n: 1 });
  passthrough = (): PassthroughSpec[] => [{ output: "result", inputs: ["list"], combine: "single" }];
  label: string;
  cachedList: unknown[] | null = [];
  literals: Record<string, number> = { n: 2 };
  width = 180; height = 160;

  constructor(init?: { label?: string }) {
    super("NthElement");
    this.label = init?.label ?? "Nth Element";
    this.addInput("list", adoptiveListIn("List"));
    this.addInput("n",    numIn("Step N"));
    this.addOutput("result", adoptiveListOut("Every Nth"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown[] | SolError };
  }
}

// ─── Interleave ───────────────────────────────────────────────────────────────
export class InterleaveNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    result: "A shorter side contributes blanks so the alternation stays aligned.",
  };

  passthrough = (): PassthroughSpec[] => [{ output: "result", inputs: ["a", "b"], combine: "agree" }];
  label: string;
  cachedList: unknown[] = [];
  width = 180; height = 160;

  constructor(init?: { label?: string }) {
    super("Interleave");
    this.label = init?.label ?? "Interleave";
    this.addInput("a", anyListIn("A"));
    this.addInput("b", anyListIn("B"));
    this.addOutput("result", adoptiveListOut("Interleaved"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown[] };
  }
}

// ─── Pad ──────────────────────────────────────────────────────────────────────
export type PadDir = "right" | "left";

export const PAD_OP_META = {
  right: { label: "PADRIGHT", description: "Appends Fill until the list reaches N elements." },
  left:  { label: "PADLEFT",  description: "Prepends Fill until the list reaches N elements." },
} satisfies Record<PadDir, { label: string; description: string }>;

export class PadNode extends GraphNode {
  static inputRoles = rolesFrom("PADRIGHT", { n: 1 });
  static socketDocs: Record<string, string> = {
    n: "A target at or below the list's length leaves it unchanged. Nothing is trimmed.",
  };

  passthrough = (): PassthroughSpec[] => [{ output: "result", inputs: ["list"], combine: "single" }];
  label: string;
  op: PadDir;
  cachedList: unknown[] | SolError | null = [];
  literals: Record<string, number> = { n: 5, fill: 0 };
  width = 180; height = 230;

  constructor(init?: { label?: string; op?: PadDir }) {
    super("Pad");
    this.label = init?.label ?? "";
    this.op = init?.op ?? "right";
    this.addInput("list", adoptiveListIn("List"));
    this.addInput("n",    numIn("Target length"));
    this.addInput("fill", numIn("Fill value"));
    this.addOutput("result", adoptiveListOut("Padded"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: unknown[] | SolError | null };
  }
}

// ─── Weighted Statistics ──────────────────────────────────────────────────────

export type WeightedOp = "wavg" | "wvar" | "wstdev";

export const WEIGHTED_OP_META = {
  wavg:   { label: "WAVG",   description: "Weighted average: `Σ(x·w) / Σw`, which is `SUMPRODUCT(x,w)` over `SUM(w)` in Excel." },
  wvar:   { label: "WVAR",   description: "Weighted sample variance with reliability weights" },
  wstdev: { label: "WSTDEV", description: "Weighted sample standard deviation: `√WVAR`" },
} satisfies Record<WeightedOp, { label: string; description: string }>;

export class WeightedNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    weights: "Pairs with Values by position, and a pair with a blank on either side is dropped. Fewer weights than values blanks the result.",
  };

  label: string;
  op: WeightedOp;
  cachedResult: number | SolError | null = null;
  width = 180; height = 200;

  constructor(init?: { label?: string; op?: WeightedOp }) {
    super("Weighted");
    this.label = init?.label ?? "";
    this.op    = init?.op    ?? "wavg";
    this.addInput("values",  listIn("Values"));
    this.addInput("weights", listIn("Weights"));
    this.addOutput("result", numOut("Result"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: number | SolError | null };
  }
}

// ─── Aggregate ────────────────────────────────────────────────────────────────

export type ReduceOp =
  | "sum" | "avg" | "min" | "max" | "count" | "countdistinct" | "median" | "product" | "stdev"
  | "geomean" | "harmean" | "sumsq" | "var_s" | "var_p" | "stdev_p" | "devsq" | "avedev" | "skew" | "skew_p" | "kurt"
  | "ptp" | "iqr" | "mad" | "sem" | "cv" | "rms" | "countblank";

export const REDUCE_OP_META = {
  sum:     { label: "SUM",     description: "Sums all values. Excel: `SUM`." },
  avg:     { label: "AVERAGE", description: "Arithmetic mean. Excel: `AVERAGE`.", keywords: "mean" },
  min:     { label: "MIN",     description: "Smallest value. Excel: `MIN`." },
  max:     { label: "MAX",     description: "Largest value. Excel: `MAX`." },
  count:   { label: "COUNT",   description: "Number of values. Excel: `COUNT`." },
  countdistinct: { label: "COUNT DISTINCT", description: "Number of unique values. Excel: `COUNTA(UNIQUE(range))`." },
  countblank: { label: "COUNTBLANK", description: "Number of blank (missing) cells. Excel: `COUNTBLANK`." },
  median:  { label: "MEDIAN",  description: "Middle value. Excel: `MEDIAN`." },
  product: { label: "PRODUCT", description: "Multiplies all values. Excel: `PRODUCT`." },
  stdev:   { label: "STDEV.S", description: "Sample standard deviation (`n−1`). Excel: `STDEV.S`.", keywords: "std sd standard deviation" },
  stdev_p: { label: "STDEV.P", description: "Population standard deviation (`n`). Excel: `STDEV.P`.", keywords: "std sd standard deviation" },
  var_s:   { label: "VAR.S",   description: "Sample variance (`n−1`). Excel: `VAR.S`." },
  var_p:   { label: "VAR.P",   description: "Population variance (`n`). Excel: `VAR.P`." },
  geomean: { label: "GEOMEAN", description: "Geometric mean (all values must be `> 0`). Excel: `GEOMEAN`." },
  harmean: { label: "HARMEAN", description: "Harmonic mean (all values must be `> 0`). Excel: `HARMEAN`." },
  sumsq:   { label: "SUMSQ",   description: "Sum of squares `Σ(xi²)`. Excel: `SUMSQ`." },
  devsq:   { label: "DEVSQ",   description: "Sum of squared deviations from the mean. Excel: `DEVSQ`." },
  avedev:  { label: "AVEDEV",  description: "Mean absolute deviation from the mean. Excel: `AVEDEV`." },
  skew:    { label: "SKEW",    description: "Sample skewness of the distribution. Excel: `SKEW`." },
  skew_p:  { label: "SKEW.P",  description: "Population skewness. Divides by `n`. Excel: `SKEW.P`." },
  kurt:    { label: "KURT",    description: "Excess kurtosis of the distribution. Excel: `KURT`." },
  ptp:     { label: "PTP",     description: "Range of the data: `max − min`. numpy `ptp` (peak to peak), R `diff(range(x))`. Excel: `MAX − MIN`." },
  iqr:     { label: "IQR",     description: "Interquartile range: the 75th minus the 25th percentile (`PERCENTILE.INC`). scipy `iqr`, R `IQR`." },
  mad:     { label: "MAD",     description: "Median absolute deviation from the median, unscaled (scipy `median_abs_deviation`; R's `mad` multiplies by 1.4826). The robust spread." },
  sem:     { label: "SEM",     description: "Standard error of the mean: sample stdev ÷ `√n`. scipy `sem`, or `sd(x)/sqrt(n)` in R." },
  cv:      { label: "CV",      description: "Coefficient of variation: sample stdev ÷ mean. scipy `variation`, or `sd(x)/mean(x)` in R." },
  rms:     { label: "RMS",     description: "Root mean square: √ of the mean of the squares." },
} satisfies Record<ReduceOp, { label: string; description: string; fx?: string; keywords?: string }>;

function aggregateResultDim(op: ReduceOp, dim: Dim, n: number): Dim {
  if (isDimensionless(dim)) return DIMENSIONLESS;
  switch (op) {
    case "sum": case "avg": case "min": case "max": case "median":
    case "geomean": case "harmean": case "stdev": case "stdev_p": case "avedev":
    case "ptp": case "iqr": case "mad": case "sem": case "rms":
      return dim;
    case "var_s": case "var_p": case "devsq": case "sumsq":
      return dimPow(dim, 2);
    case "product":
      return dimPow(dim, n);
    default:
      return DIMENSIONLESS;
  }
}

/** The ops whose answer over dates is itself a date; a sum or a spread of dates is not. */
const DATE_READING_OPS: ReadonlySet<ReduceOp | RunningOp> = new Set(["avg", "min", "max", "median"]);


export class AggregateNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    list: "Blank cells are skipped, not counted as zero. One error cell makes the whole result that error.",
  };

  /** Receives UnitCell tags intact and runs the dimension algebra itself. */
  unitAware = true;
  label: string;
  op: ReduceOp;
  cachedResult: number | UnitCell | SolError | null = null;
  width = 180;
  height = 160;

  constructor(init?: { label?: string; op?: ReduceOp }) {
    super("Aggregate");
    this.label = init?.label ?? "";
    this.op = init?.op ?? "sum";
    this.addInput("list",    AggregateNode.listFor(this.op));
    this.addOutput("result", numOut("Result"));
  }

  /** COUNT DISTINCT and COUNTBLANK count any scalar list (names, dates, logicals); every other op reads numbers. */
  static listFor(op: ReduceOp) {
    return op === "countdistinct" || op === "countblank" ? anyListIn("List") : listIn("List");
  }

  setOp(next: ReduceOp): void {
    this.op = next;
    this.inputs.list!.socket = AggregateNode.listFor(next).socket;
  }

  formatCarry(): FormatCarrySpec[] {
    const probe: Dim = { length: 1 };
    if (!dimEqual(aggregateResultDim(this.op, probe, 2), probe)) return [];
    return [{ output: "result", inputs: ["list"], ...(DATE_READING_OPS.has(this.op) ? {} : { notDate: true as const }) }];
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: number | UnitCell | SolError | null };
  }
}

// ─── RANDARRAY ────────────────────────────────────────────────────────────────

export const RANDARRAY_MODE_META: Record<ShapeMode, { label: string; title: string }> = {
  list: { label: "List", title: "Count draws in a list" },
  grid: { label: "Grid", title: "A table of draws, Rows by Columns" },
};

export class RandArrayNode extends GraphNode {
  /** The modes the card switches between; the Reference offers them as chips. */
  static modeMeta = RANDARRAY_MODE_META;
  static inputRoles = rolesFrom("RANDARRAY", { count: 0, rows: 0, cols: 1, min: 2, max: 3 });
  static socketDocs: Record<string, string> = {
    list: "Draws hold until a recalculation. A new Min or Max rescales the same draws rather than rerolling.",
    table: "Draws hold until a recalculation. A new Min or Max rescales the same draws rather than rerolling.",
  };

  label: string;
  mode: ShapeMode;
  integer = false;
  cachedList: number[] | number[][] | SolError | null = [];
  literals: Record<string, number> = {};
  width = 180; height = 250;

  constructor(init?: { label?: string; integer?: boolean; mode?: ShapeMode }) {
    super("RandArray");
    this.label = init?.label ?? "RANDARRAY";
    if (init?.integer != null) this.integer = init.integer;
    this.mode = init?.mode === "grid" ? "grid" : "list";
    this._rebuildSockets();
  }

  // Removes every socket, so callers prune all of this node's cables first (applyShapeMode).
  _rebuildSockets(): void {
    for (const key of Object.keys(this.inputs)) this.removeInput(key);
    for (const key of Object.keys(this.outputs)) this.removeOutput(key);
    this.cachedList = [];
    // Each mode's typed values stay put, so a round trip keeps what was typed.
    if (this.mode === "grid") {
      this.literals.rows ??= 10;
      this.literals.cols ??= 10;
      this.addInput("rows", numIn("Rows"));
      this.addInput("cols", numIn("Columns"));
    } else {
      this.literals.count ??= 10;
      this.addInput("count", numIn("Count"));
    }
    this.addInput("min",   numIn("Min"));
    this.addInput("max",   numIn("Max"));
    if (this.mode === "grid") this.addOutput("table", tableOut("Table"));
    else this.addOutput("list", listOut("List"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { list?: number[] | SolError | null; table?: number[][] | SolError | null };
  }
}

// ─── XMATCH ───────────────────────────────────────────────────────────────────

export type { XMatchMatchMode, XMatchSearchMode };

export const XMATCH_MATCH_MODE_META: Record<XMatchMatchMode, string> = {
  exact:        "Exact match (0)",
  next_larger:  "Exact or next larger (1)",
  next_smaller: "Exact or next smaller (-1)",
};

export const XMATCH_SEARCH_MODE_META: Record<XMatchSearchMode, { label: string; title: string }> = {
  first: { label: "First", title: "On duplicate values, return the first match, scanning top to bottom" },
  last:  { label: "Last",  title: "On duplicate values, return the last match, scanning bottom to top" },
};

export class XMatchNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    value: "Text matches ignore case, like Excel's lookups. The approximate modes compare numbers and dates only.",
    result: "1-based. #N/A when not found.",
  };

  label: string;
  matchMode: XMatchMatchMode;
  searchMode: XMatchSearchMode;
  cachedResult: XMatchResult = null;
  literals: Record<string, number> = {};
  stringLiterals: Record<string, string> = {};
  literalKinds: Record<string, KeyedKind> = {};
  width = 180; height = 232;

  constructor(init?: { label?: string; matchMode?: XMatchMatchMode; searchMode?: XMatchSearchMode }) {
    super("XMatch");
    this.label      = init?.label      ?? "XMATCH";
    this.matchMode  = init?.matchMode  ?? "exact";
    this.searchMode = init?.searchMode ?? "first";
    this.addInput("value",  anyComboIn("Lookup value"));
    this.addInput("array",  adoptiveListIn("Array"));
    this.addOutput("result", numListOut("Position"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: XMatchResult };
  }
}

type XMatchResult = number | SolError | null | (number | SolError | null)[];

// ─── GROUPBY ─────────────────────────────────────────────────────────────────

export type GroupByOp = "sum" | "avg" | "min" | "max" | "count";

export const GROUP_BY_OP_META: Record<GroupByOp, { label: string; description: string }> = {
  sum:   { label: "SUM",   description: "Sum values in each group" },
  avg:   { label: "AVERAGE", description: "Average values in each group" },
  min:   { label: "MIN",   description: "Minimum value in each group" },
  max:   { label: "MAX",   description: "Maximum value in each group" },
  count: { label: "COUNT", description: "Count of items in each group" },
};

export class GroupListsNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    values: "Pairs with Keys by position. Rows beyond the shorter list are ignored.",
    result: "One row per unique key: Key (adopting the keys input's element type) and the aggregated Value.",
  };

  label: string;
  agg: GroupByOp;
  cachedResult: FrameValue | null = null;
  width = 180; height = 220;

  constructor(init?: { label?: string; agg?: GroupByOp }) {
    super("GroupBy");
    this.label = init?.label ?? "Group Lists";
    this.agg    = init?.agg    ?? "sum";
    this.addInput("keys",   anyListIn("Keys"));
    this.addInput("values", listIn("Values"));
    this.addOutput("result", frameOut("Groups"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: FrameValue | null };
  }
}

// ─── Coalesce / Fill ────────────────────────────────────────────────────────────

export type FillOp =
  | "constant" | "ffill" | "bfill"
  | "mean" | "median" | "mode"
  | "interpolate" | "drop" | "coalesce";

// `fx` is declared, not despaced: despacing would split the FILL* family and collide with stats.ts INTERPOLATE.
export const FILL_OP_META = {
  constant:    { label: "Constant",       fx: "FILLVALUE",       description: "Replaces each missing (`null`) cell with a constant. Excel: `IF`." },
  ffill:       { label: "Forward fill",   fx: "FILLFORWARD",     description: "Carries the last present value forward over gaps. Pandas: `ffill`." },
  bfill:       { label: "Backward fill",  fx: "FILLBACKWARD",    description: "Carries the next present value back over gaps. Pandas: `bfill`." },
  mean:        { label: "Mean",           fx: "FILLMEAN",        description: "Imputes gaps with the mean of present values." },
  median:      { label: "Median",         fx: "FILLMEDIAN",      description: "Imputes gaps with the median of present values." },
  mode:        { label: "Mode",           fx: "FILLMODE",        description: "Imputes gaps with the most common present value." },
  interpolate: { label: "Interpolate",    fx: "FILLINTERPOLATE", description: "Linearly interpolates interior gaps between bracketing present values." },
  drop:        { label: "Drop missing",   fx: "FILLDROP",        description: "Removes missing (`null`) cells, shortening the list. Pandas: `dropna`." },
  coalesce:    { label: "Coalesce",       fx: "COALESCE",        description: "First present value from List then each Else in order, per position. SQL: `COALESCE`." },
} satisfies Record<FillOp, { label: string; fx: string; description: string }>;

type Cell = number | null | SolError;

export class FillNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    value: "Only the Fill with value operation reads it.",
  };

  label: string;
  op: FillOp;
  cachedList: Cell[] = [];
  literals: Record<string, number> = { value: 0 };
  nextInputId = 0;
  width = 200; height = 175;

  constructor(init?: { label?: string; op?: FillOp; valueKeys?: string[] }) {
    super("Fill");
    this.label = init?.label ?? "";
    this.op = init?.op ?? "constant";
    this.addInput("list",  listIn("List"));
    this.addInput("value", numIn("Fill with"));
    // extractInit's valueKeys include the fixed inputs, so keep only this node's Else keys.
    const elseInit = init?.valueKeys?.filter((k) => /^e\d+$/.test(k)) ?? [];
    if (elseInit.length) for (const k of elseInit) this.addElseInput(k);
    else this.addValueInput();
    this.addOutput("result", listOut("Filled"));
  }

  private addElseInput(key: string): void {
    this.addInput(key, listIn("Else"));
    const n = parseInt(key.slice(1), 10);
    if (Number.isFinite(n)) this.nextInputId = Math.max(this.nextInputId, n + 1);
  }

  addValueInput(): string {
    const key = `e${this.nextInputId}`;
    this.addElseInput(key);
    return key;
  }

  removeValueInput(key: string): void {
    if (/^e\d+$/.test(key)) this.removeInput(key);
  }

  elseKeys(): string[] {
    return Object.keys(this.inputs).filter((k) => /^e\d+$/.test(k));
  }

  passthrough(): PassthroughSpec[] {
    return this.op === "coalesce"
      ? [{ output: "result", inputs: ["list", ...this.elseKeys()], combine: "agree" }]
      : [{ output: "result", inputs: ["list"], combine: "single" }];
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: Cell[] };
  }
}

// ─── SPECTRUM (FFT) ──────────────────────────────────────────────────────────
export class SpectrumNode extends GraphNode {
  static inputRoles = { rate: setting(1) };
  static socketDocs: Record<string, string> = {
    rate: "Samples per unit time (Hz if per second); the frequency column is in those units. Leave at 1 for frequency in cycles per sample.",
    result: "One row per frequency bin 0..n/2: frequency, magnitude (a pure sine of amplitude A reads A), phase in radians.",
  };
  label: string;
  literals: Record<string, number> = { rate: 1 };
  cachedResult: ListCell[][] | SolError | null = null;
  width = 200; height = 160;

  constructor(init?: { label?: string }) {
    super("Spectrum");
    this.label = init?.label ?? "Spectrum (FFT)";
    this.addInput("list", listIn("Signal"));
    this.addInput("rate", numIn("Sample rate"));
    this.addOutput("result", tableOut("frequency, magnitude, phase"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[][] | SolError | null };
  }
}

// ─── SMOOTH ───────────────────────────────────────────────────────────────────
export type SmoothOp = "savgol" | "lowess" | "gaussian" | "mean" | "median";
type SmoothParam = { key: string; label: string; def: number };
const SIZE: SmoothParam = { key: "size", label: "Size", def: 3 };
export const SMOOTH_OP_META: Record<SmoothOp, { label: string; fx: string; params: SmoothParam[]; grid: boolean; description: string }> = {
  savgol:   { label: "Savitzky–Golay", fx: "SAVGOL", grid: false, params: [{ key: "window", label: "Window", def: 5 }, { key: "order", label: "Order", def: 2 }], description: "Polynomial least-squares over a sliding window (odd width); keeps peak shape better than a moving average. scipy `savgol_filter`, R `signal::sgolayfilt`." },
  lowess:   { label: "LOWESS",         fx: "LOWESS", grid: false, params: [{ key: "frac", label: "Fraction", def: 0.67 }], description: "Locally weighted linear regression over the nearest fraction of points, three robust passes. statsmodels `lowess`, R `lowess` / `loess`." },
  gaussian: { label: "Gaussian", fx: "GAUSSIANSMOOTH", grid: true, params: [{ key: "sigma", label: "Sigma", def: 1 }], description: "Gaussian-weighted average, σ in samples (in cells on a grid), edges reflected. scipy `gaussian_filter1d` / `gaussian_filter`, MATLAB `imgaussfilt`." },
  mean:     { label: "Mean Filter",   fx: "MEANSMOOTH",     grid: true, params: [SIZE], description: "The average over a centered window Size wide (Size × Size on a grid), edges reflected. scipy `uniform_filter`, MATLAB `movmean` / `smoothdata2`." },
  median:   { label: "Median Filter", fx: "MEDIANSMOOTH",   grid: true, params: [SIZE], description: "The median over a centered window Size wide (Size × Size on a grid), edges reflected: clears lone spikes without blurring steps. scipy `median_filter` / `medfilt`, MATLAB `medfilt2`." },
};
export const SMOOTH_MODE_META: Record<ShapeMode, { label: string; title: string }> = {
  list: { label: "List", title: "Smooth a series" },
  grid: { label: "Grid", title: "Smooth a table of numbers over its rows and columns at once" },
};

export class SmoothNode extends GraphNode {
  /** The modes the card switches between; the Reference offers them as chips. */
  static modeMeta = SMOOTH_MODE_META;
  /** Receives UnitCell tags intact: a list's items smooth in their one unit, and the answer wears it. */
  unitAware = true;
  static inputRoles = { window: setting(LEFT_OUT, "5"), order: setting(LEFT_OUT, "2"), frac: setting(LEFT_OUT, "0.67"), sigma: setting(LEFT_OUT, "1"), size: setting(LEFT_OUT, "3") };
  static socketDocs: Record<string, string> = {
    list: "Blank and error cells are skipped by the fits and stay blank in the result.",
    grid: "A table of numbers. Blank cells stay blank, and their neighbors average over the numbers present.",
    window: "Odd number of neighbors, larger than the order.",
    order: "Degree of the polynomial fitted in each window, below the window's width.",
    frac: "Share of the points in each local fit, 0–1; larger is smoother.",
    sigma: "The spread in positions, cells on a grid; neighbors up to four sigmas away count.",
    size: "Odd window width: 3 takes one neighbor each side, a 3 × 3 block on a grid.",
    result: "The same length as the list, or the same shape as the grid, each blank left in its place.",
  };
  label: string;
  op: SmoothOp;
  mode: ShapeMode;
  literals: Record<string, number> = {};
  cachedList: ListCell[] | ListCell[][] = [];
  width = 190; height = 200;

  constructor(init?: { label?: string; op?: SmoothOp; mode?: ShapeMode }) {
    super("Smooth");
    this.mode = init?.mode === "grid" ? "grid" : "list";
    const op = init?.op && init.op in SMOOTH_OP_META ? init.op : "savgol";
    this.op = this.mode === "grid" && !SMOOTH_OP_META[op].grid ? "gaussian" : op;
    this.label = init?.label ?? "";
    this._rebuildSockets();
  }

  // Removes every socket, so callers prune all of this node's cables first (applyShapeMode).
  _rebuildSockets(): void {
    for (const key of Object.keys(this.inputs)) this.removeInput(key);
    for (const key of Object.keys(this.outputs)) this.removeOutput(key);
    this.cachedList = [];
    if (this.mode === "grid" && !SMOOTH_OP_META[this.op].grid) this.op = "gaussian";
    const grid = this.mode === "grid";
    this.addInput(grid ? "grid" : "list", grid ? tableIn("Grid") : listIn("List"));
    for (const prm of SMOOTH_OP_META[this.op].params) { this.addInput(prm.key, numIn(prm.label)); this.literals[prm.key] ??= prm.def; }
    this.addOutput("result", grid ? tableOut("Smoothed") : listOut("Smoothed"));
  }

  setOp(next: SmoothOp): string[] {
    if (next === this.op) return [];
    const before = SMOOTH_OP_META[this.op].params.map((q) => q.key), after = SMOOTH_OP_META[next].params;
    const removed = before.filter((k) => !after.some((q) => q.key === k));
    this.op = next;
    for (const k of removed) if (this.inputs[k]) this.removeInput(k);
    for (const q of after) { if (!this.inputs[q.key]) this.addInput(q.key, numIn(q.label)); this.literals[q.key] ??= q.def; }
    return removed;
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[] | ListCell[][] | SolError | null };
  }
}

// ─── CONNECTED REGIONS ─────────────────────────────────────────────────────────────────
export class ConnectedRegionsNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    grid: "A table of numbers. Every non-zero cell joins the patch it touches; zeros and blanks divide them.",
    result: "Each cell's patch number, 1, 2, 3… in reading order, and 0 between patches; the highest number is the count.",
  };
  label: string;
  diagonal = false;
  cachedResult: ListCell[][] | SolError | null = null;
  width = 200; height = 200;

  constructor(init?: { label?: string; diagonal?: boolean }) {
    super("ConnectedRegions");
    this.label = init?.label ?? "Connected Regions";
    this.diagonal = init?.diagonal === true;
    this.addInput("grid", tableIn("Grid"));
    this.addOutput("result", tableOut("Regions"));
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: ListCell[][] | SolError | null };
  }
}

// ─── FIND PEAKS ───────────────────────────────────────────────────────────────
export const FIND_PEAKS_MODE_META: Record<ShapeMode, { label: string; title: string }> = {
  list: { label: "List", title: "Peaks along a series" },
  grid: { label: "Grid", title: "Cells above every neighbor in a table of numbers" },
};

export class FindPeaksNode extends GraphNode {
  /** The modes the card switches between; the Reference offers them as chips. */
  static modeMeta = FIND_PEAKS_MODE_META;
  static inputRoles = { height: setting(LEFT_OUT, "none"), distance: setting(LEFT_OUT, "none"), prominence: setting(LEFT_OUT, "none") };
  static socketDocs: Record<string, string> = {
    result: "One row per local maximum that passes every filter: Position (1-based) and Height; on a grid, Row, Column and Height.",
    grid: "A table of numbers. A peak is above all of its up to eight neighbors; a blank is never one.",
    height: "Empty, there is no minimum; the same for the two filters below.",
    distance: "Minimum spacing between kept peaks (in samples); the higher peak wins.",
    prominence: "Minimum rise above the higher of the two surrounding valleys: the filter that separates peaks from ripples.",
  };
  label: string;
  mode: ShapeMode;
  literals: Record<string, number> = {};
  cachedResult: FrameValue | null = null;
  width = 190; height = 230;

  constructor(init?: { label?: string; mode?: ShapeMode }) {
    super("FindPeaks");
    this.label = init?.label ?? "Find Peaks";
    this.mode = init?.mode === "grid" ? "grid" : "list";
    this._rebuildSockets();
  }

  // Removes every socket, so callers prune all of this node's cables first (applyShapeMode).
  _rebuildSockets(): void {
    for (const key of Object.keys(this.inputs)) this.removeInput(key);
    for (const key of Object.keys(this.outputs)) this.removeOutput(key);
    this.cachedResult = null;
    if (this.mode === "grid") {
      this.addInput("grid", tableIn("Grid"));
      this.addInput("height", numIn("Min height"));
    } else {
      this.addInput("list", listIn("List"));
      this.addInput("height", numIn("Min height"));
      this.addInput("distance", numIn("Min distance"));
      this.addInput("prominence", numIn("Min prominence"));
    }
    this.addOutput("result", frameOut("Peaks"));
  }

  frameShape(): Shape | null {
    return this.mode === "grid"
      ? cardShapeOnCore(this, "result", { grid: [[[0, 1, 0], [1, 5, 1], [0, 1, 0]]] })
      : cardShapeOnCore(this, "result", { list: [[0, 3, 0, 5, 0]] });
  }

  data(inputs: Record<string, unknown[] | undefined>): { result: FrameValue | null } {
    return nodeOnCore(this, inputs) as { result: FrameValue | null };
  }
}
