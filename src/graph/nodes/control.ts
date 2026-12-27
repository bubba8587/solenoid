// [[C44]] dateSerials, [[B11]] maximalMerge
import { GraphInput, GraphNode, GraphOutput } from "../graphModel";
import { nodeOnCore } from "../nodeOnCore";
import { numberSocket, stringSocket, dateSocket, logicalSocket, AdoptiveSocket, MutableSocket, type SocketDataType } from "../sockets";
import { frameIn, frameOut, dateOut, numOut, tableOut, numListIn, readInput, chartOut, valueTypedOut, logicalListOut } from "./shared";
import type { ChartValue } from "../chartValue";
import type { PassthroughSpec } from "./passthrough";
import { shapeOfFrameValue, type Shape } from "../frameShape";
import type { FrameShapeContext } from "./frameShapeHook";
import type { FrameHint } from "../frameHint";
import type { FrameValue, FrameColType } from "../frame";
import type { FrameRef } from "../frameBackend";
import { jsDateToSerial, parseDate, formatDateSerial, DEFAULT_DATE_FORMAT } from "./date";
import { settingsStore } from "../settingsStore";
import { raiseWatched } from "./display";
import type { SolError } from "../errorValue";
import { isDateStyle, type FormatAnnotation, type FormatStyleId, type DecimalMode, type TextCase, type TextAlign, type LogicalStyle, type NegativeStyle, type ScaleMode } from "../formatAnnotationStore";
import type { TableElemType } from "./matrix";
import { clamp } from "./mathUtils";

export type SlicerCell = number | string | boolean;

export class CableSwitchNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    out: "One mode routes the active input through unchanged, keeping its type and unit. Many mode collects the checked inputs into a cube of name and value rows.",
  };
  label: string;
  /** Not named `selected`, which is GraphNode's selection flag. */
  activeIndex: number;
  /** Each wired input's source card name, stamped before each pass (`resolveSwitchNames`); never saved. */
  _sourceNames: Record<string, string> = {};
  static coreFields = ["_sourceNames"];
  multiSelect: boolean;
  selectedKeys: string[];
  cachedValue: unknown = null;
  nextInputId = 0;
  /** Its own MutableSocket instance, so a retype never touches a shared singleton. */
  readonly outSocket = new MutableSocket("trueany");
  width = 200; height = 220;

  constructor(init?: { label?: string; activeIndex?: number; valueKeys?: string[]; multiSelect?: boolean; selectedKeys?: string[] }) {
    super("CableSwitch");
    this.label = init?.label ?? "Input Switch";
    this.activeIndex = init?.activeIndex ?? 0;
    this.multiSelect = init?.multiSelect ?? false;
    this.selectedKeys = [...(init?.selectedKeys ?? [])];
    this.outSocket.setType(this.multiSelect ? "cube" : "trueany");
    this.addOutput("out", new GraphOutput(this.outSocket, "Out"));
    if (init?.valueKeys?.length) {
      for (const k of init.valueKeys) this.addInputWithKey(k);
    } else {
      for (let i = 0; i < 2; i++) this.addValueInput();
    }
  }

  private addInputWithKey(key: string): void {
    this.addInput(key, new GraphInput(new AdoptiveSocket()));
    const n = parseInt(key.replace(/^v/, ""), 10);
    if (Number.isFinite(n)) this.nextInputId = Math.max(this.nextInputId, n + 1);
  }

  addValueInput(): string {
    const key = `v${this.nextInputId}`;
    this.addInputWithKey(key);
    return key;
  }

  removeValueInput(key: string): void {
    // `activeIndex` is positional, so removing a slot above the live one must shift it to follow the chosen slot.
    const idx = Object.keys(this.inputs).indexOf(key);
    this.removeInput(key);
    this.selectedKeys = this.selectedKeys.filter((k) => k !== key);
    if (idx >= 0 && idx < this.activeIndex) this.activeIndex -= 1;
    const n = Object.keys(this.inputs).length;
    this.activeIndex = n ? clamp(this.activeIndex, 0, n - 1) : 0;
  }

  /** An input's name: its source card's, else its place ("Input 2"). */
  titleFor(key: string): string {
    return this._sourceNames[key] || `Input ${Object.keys(this.inputs).indexOf(key) + 1}`;
  }

  passthrough(): PassthroughSpec[] {
    if (this.multiSelect) return [];
    return [{ output: "out", inputs: Object.keys(this.inputs), combine: "active", activeIndex: () => this.activeIndex }];
  }

  syncOutputType(): boolean {
    const want: SocketDataType = this.multiSelect ? "cube" : "trueany";
    if (this.outSocket.dataType === want) return false;
    this.outSocket.setType(want);
    return true;
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { out: unknown };
  }
}

/** Hands on what In held at the end of the previous recalculation, so a cable cycle through it steps instead of
 *  reading `#CIRC!` ([[compute-pass#Delayed Pass]]). The engine never fetches its input (`model.rs`, `Host::delayed`); the app
 *  pass hands it the next value afterwards (`advanceDelayedPasses`). */
export class DelayedPassNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    out: "What In held at the end of the previous recalculation; Start before the first one and after Reset.",
  };
  label: string;
  literals: Record<string, number> = { start: 0 };
  /** The value it hands on this recalculation, `undefined` until the first step; not saved, so a reopened document
   *  starts from Start. */
  held: unknown = undefined;
  /** Recalculations since it was added, opened or reset. */
  stepCount = 0;
  cachedValue: unknown = null;
  readonly outSocket = new MutableSocket("trueany");
  width = 200; height = 150;

  constructor(init?: { label?: string }) {
    super("DelayedPass");
    this.label = init?.label ?? "Delayed Pass";
    this.addInput("in", new GraphInput(new AdoptiveSocket(), "In"));
    this.addInput("start", numListIn("Start"));
    this.addOutput("out", new GraphOutput(this.outSocket, "Out"));
  }

  reset(): void {
    this.held = undefined;
    this.stepCount = 0;
  }

  passthrough(): PassthroughSpec[] {
    return [{ output: "out", inputs: ["in"], combine: "single" }];
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { out: unknown } {
    const out = this.held === undefined ? readInput(inputs.start, this.literals.start ?? 0) : this.held;
    this.cachedValue = out;
    return { out };
  }
}

type DelayEditor = {
  getNodes(): readonly unknown[];
  getConnections(): readonly { source: string; sourceOutput: string; target: string; targetInput: string }[];
};
type DelayEngine = { fetch(id: string): Promise<Record<string, unknown>>; invalidate(id: string, keepCaches: boolean): unknown };

/** After a recalculation: each Delayed Pass card takes what its input now holds, for the next one. Every source is read
 *  before any card moves, so one card's new value can't leak into another's this step; a card whose value moved has
 *  what it reaches cleared, so the next recalculation computes from it. */
export async function advanceDelayedPasses(editor: DelayEditor, engine: DelayEngine): Promise<void> {
  const cards = editor.getNodes().filter((n): n is DelayedPassNode => n instanceof DelayedPassNode);
  if (!cards.length) return;
  const conns = editor.getConnections();
  const next = await Promise.all(cards.map(async (card) => {
    const c = conns.find((x) => x.target === card.id && x.targetInput === "in");
    if (!c) return undefined;
    try {
      return (await engine.fetch(c.source))[c.sourceOutput] ?? null;
    } catch {
      return card.held;
    }
  }));
  cards.forEach((card, i) => {
    card.stepCount += 1;
    if (Object.is(next[i], card.held)) return;
    card.held = next[i];
    engine.invalidate(card.id, false);
  });
}

export class AngleDialNode extends GraphNode {
  label: string;
  value: number;   // degrees, 0–359
  step: number;
  width  = 160;
  height = 175;

  constructor(init?: { label?: string; value?: number; step?: number }) {
    super("AngleDial");
    this.label = init?.label ?? "Angle Dial";
    this.value = init?.value ?? 0;
    this.step  = init?.step  ?? 15;
    this.addOutput("value", new GraphOutput(numberSocket, "Degrees"));
  }

  data(inputs: Record<string, unknown[] | undefined> = {}) {
    return nodeOnCore(this, inputs) as { value: number };
  }
}

const relativeDatesAllowed = (): boolean => settingsStore.get("relativeDates");

export type ValueInputOp = TableElemType;

/** The one place each type is named: the card's toggle and the Add menu's search rows both read it. The keywords carry the retired single-type inputs' names, so "date input" still finds its row. */
export const VALUE_INPUT_OP_META = {
  number:  { label: "Number",  keywords: "number input numeric scalar literal constant", accents: ["number"] },
  string:  { label: "Text",    keywords: "text input string literal", accents: ["string"] },
  date:    { label: "Date",    keywords: "date input day calendar picker serial", accents: ["date"] },
  logical: { label: "Boolean", keywords: "boolean input logical true false checkbox toggle", accents: ["logical"] },
} satisfies Record<ValueInputOp, { label: string; keywords?: string; accents: readonly SocketDataType[] }>;

const VALUE_INPUT_OPS = Object.keys(VALUE_INPUT_OP_META) as ValueInputOp[];

const todayText = () => formatDateSerial(Math.floor(jsDateToSerial(new Date())), DEFAULT_DATE_FORMAT);

function valueSocketFor(t: ValueInputOp) {
  switch (t) {
    case "number":  return numberSocket;
    case "string":  return stringSocket;
    case "date":    return dateSocket;
    case "logical": return logicalSocket;
  }
}

/** The typed text across a type switch: kept where it still reads in the new type, else carried by meaning or reset to the type's default. */
export function carryValueText(text: string, to: ValueInputOp): string {
  const t = text.trim();
  const n = t === "" ? NaN : Number(t);
  const isTrue = /^true$/i.test(t);
  switch (to) {
    case "string":  return text;
    case "number":  return Number.isFinite(n) ? t : isTrue ? "1" : "0";
    case "logical": return isTrue || (Number.isFinite(n) && n !== 0) ? "TRUE" : "FALSE";
    case "date": {
      const d = parseDate(t, relativeDatesAllowed() ? { relative: true } : undefined);
      return typeof d === "number" && Number.isFinite(d) ? text : todayText();
    }
  }
}

/** One typed value of any scalar type, with its display format and unit set on the card itself ([[C118]] formatTravelsWithValue). */
export class ValueInputNode extends GraphNode {
  label: string;
  op: ValueInputOp;
  value: string;
  format: FormatStyleId;
  customPattern: string;
  decimalDigits: number;
  decimalMode: DecimalMode;
  unit: string;
  customUnit: string;
  textCase: TextCase;
  chip: boolean;
  logicalStyle: LogicalStyle;
  bold: boolean;
  italic: boolean;
  textScale: number;
  textAlign: TextAlign;
  textMarkdown: boolean;
  textMono: boolean;
  grouping: boolean;
  negativeStyle: NegativeStyle;
  scaleMode: ScaleMode;
  width = 180;
  height = 140;
  cachedValue: unknown = null;
  /** The relative phrase the body last read and its day ([[C44]] dateSerials), and the alert it shows when the same
   *  phrase lands on a new day; the body sets them, and reads the first two back. */
  lastRelativeText: string | null = null;
  lastRelativeSerial: number | null = null;
  alertKey: string | null = null;
  alertMessage: string | null = null;
  static coreFields = ["relativeDates", "lastRelativeText", "lastRelativeSerial"] as const;
  /** Settings ▸ Relative dates, read by the body on every call. */
  get relativeDates(): boolean {
    return relativeDatesAllowed();
  }
  /** What was typed under each op this session, so switching away and back restores it; only the shown op's text is saved ([[C28]] literalsIffEditable). */
  private entryByOp: Partial<Record<ValueInputOp, string>> = {};

  constructor(init?: {
    label?: string;
    op?: ValueInputOp;
    value?: string;
    format?: FormatStyleId;
    customPattern?: string;
    decimalDigits?: number;
    decimalMode?: DecimalMode;
    unit?: string;
    customUnit?: string;
    textCase?: TextCase;
    chip?: boolean;
    logicalStyle?: LogicalStyle;
    bold?: boolean;
    italic?: boolean;
    textScale?: number;
    textAlign?: TextAlign;
    textMarkdown?: boolean;
    textMono?: boolean;
    grouping?: boolean;
    negativeStyle?: NegativeStyle;
    scaleMode?: ScaleMode;
  }) {
    super("ValueInput");
    this.label = init?.label ?? "Value Input";
    this.op = init?.op && VALUE_INPUT_OPS.includes(init.op) ? init.op : "number";
    this.value = init?.value ?? (this.op === "date" ? todayText() : this.op === "logical" ? "FALSE" : this.op === "number" ? "0" : "");
    this.format = init?.format ?? "auto";
    this.customPattern = init?.customPattern ?? "0.00";
    this.decimalDigits = init?.decimalDigits ?? 2;
    this.decimalMode = init?.decimalMode ?? "places";
    this.unit = init?.unit ?? "none";
    this.customUnit = init?.customUnit ?? "";
    this.textCase = init?.textCase ?? "none";
    this.chip = init?.chip ?? false;
    this.logicalStyle = init?.logicalStyle ?? "truefalse";
    // The Format Controller's defaults, so a merged FC's picks read the same here.
    this.bold = init?.bold ?? false;
    this.italic = init?.italic ?? false;
    this.textScale = init?.textScale ?? 14;
    this.textAlign = init?.textAlign ?? "right";
    this.textMarkdown = init?.textMarkdown ?? false;
    this.textMono = init?.textMono ?? false;
    this.grouping = init?.grouping ?? true;
    this.negativeStyle = init?.negativeStyle ?? "minus";
    this.scaleMode = init?.scaleMode ?? "none";
    this.addOutput("value", new GraphOutput(valueSocketFor(this.op), "Value"));
  }

  /** Swaps the output socket in place; the caller follows with `retypeOutputCables`. A type never used this session gets the text carried by meaning. */
  setOp(t: ValueInputOp): boolean {
    if (t === this.op) return false;
    this.entryByOp[this.op] = this.value;
    this.value = this.entryByOp[t] ?? carryValueText(this.value, t);
    this.op = t;
    const out = this.outputs.value;
    if (out) out.socket = valueSocketFor(t);
    return true;
  }

  /** A pick outside the current type stays saved and sits inert, as on the Format Controller. */
  effectiveFormat(): FormatStyleId {
    if (this.op === "date") return isDateStyle(this.format) ? this.format : "date_dmy";
    return isDateStyle(this.format) ? "auto" : this.format;
  }

  annotationFor(outKey: string): FormatAnnotation | undefined {
    if (outKey !== "value") return undefined;
    const numeric = this.op === "number";
    return {
      format: this.effectiveFormat(),
      customPattern: this.customPattern,
      decimalDigits: this.decimalDigits,
      decimalMode: this.decimalMode,
      unit: numeric ? this.unit : "none",
      customUnit: numeric ? this.customUnit : "",
      textCase: this.textCase,
      chip: this.chip,
      logicalStyle: this.logicalStyle,
      bold: this.bold,
      italic: this.italic,
      textScale: this.textScale,
      textAlign: this.textAlign,
      textMarkdown: this.textMarkdown,
      textMono: this.textMono,
      grouping: this.grouping,
      negativeStyle: this.negativeStyle,
      scaleMode: this.scaleMode,
    };
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { value: unknown } {
    return nodeOnCore(this, inputs) as { value: unknown };
  }

  static coreWatch = "alertKey";
  coreWatched(): void {
    raiseWatched(this, "Value Input");
  }
}

export class DateRangeNode extends GraphNode {
  label: string;
  literals: Record<string, number | null>;
  width  = 190;
  height = 150;

  constructor(init?: { label?: string }) {
    super("DateRange");
    this.label = init?.label ?? "Date Range";
    const today = Math.floor(jsDateToSerial(new Date()));
    this.literals = { start: today, end: today + 7 };
    this.addOutput("start", dateOut("Start"));
    this.addOutput("end",   dateOut("End"));
  }

  data(inputs: Record<string, unknown[] | undefined> = {}) {
    return nodeOnCore(this, inputs) as { start: number | null; end: number | null };
  }
}

export class XYPadNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    x: "Normalized 0 to 1.",
    y: "Normalized 0 to 1.",
  };
  label: string;
  literals: Record<string, number> = { fx: 0.5, fy: 0.5 };
  width  = 180;
  height = 230;

  constructor(init?: { label?: string; fx?: number; fy?: number }) {
    super("XYPad");
    this.label = init?.label ?? "XY Pad";
    if (typeof init?.fx === "number") this.literals.fx = init.fx;
    if (typeof init?.fy === "number") this.literals.fy = init.fy;
    this.addOutput("x", numOut("X"));
    this.addOutput("y", numOut("Y"));
  }

  data(inputs: Record<string, unknown[] | undefined> = {}) {
    return nodeOnCore(this, inputs) as { x: number; y: number };
  }
}

export class SlicerNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    result: "An empty selection passes every row through instead of none.",
  };
  label: string;
  selectedColumn: string = "";
  selectedValues: SlicerCell[] = [];
  multiSelect    = false;
  cachedColumns: string[] = [];
  cachedColumnType: FrameColType = "number";
  cachedUniqueValues: SlicerCell[] = [];
  cachedResult: FrameValue | SolError | null = null;
  width  = 240;
  height = 240;

  constructor(init?: { label?: string; selectedColumn?: string; selectedValues?: SlicerCell[]; multiSelect?: boolean }) {
    super("Slicer");
    this.label = init?.label ?? "Slicer";
    if (init?.selectedColumn != null) this.selectedColumn = init.selectedColumn;
    if (Array.isArray(init?.selectedValues)) this.selectedValues = init.selectedValues;
    if (typeof init?.multiSelect === "boolean") this.multiSelect = init.multiSelect;
    this.addInput("frame", frameIn("Frame"));
    this.addOutput("result", frameOut("Filtered"));
  }

  frameShape(_outKey: string, ctx: FrameShapeContext): Shape | null {
    return ctx.inputShape("frame");
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as { result: FrameRef | FrameValue | SolError | null };
  }
}

export type TimelineGranularity = "day" | "month" | "quarter" | "year";
const TIMELINE_GRANULARITIES: readonly TimelineGranularity[] = ["day", "month", "quarter", "year"];

/** Interactive date-period strip filtering a Frame and emitting a per-row logical mask for PIVOTBY's Filter input. */
export class TimelineNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    result: "An empty selection passes every row through.",
    mask: "One TRUE/FALSE per input row, ready for PIVOTBY's Filter input.",
  };
  label: string;
  selectedColumn = "";
  granularity: TimelineGranularity = "month";
  startDate: number | null = null;
  endDate: number | null = null;
  cachedDateColumns: string[] = [];
  cachedMinDate: number | null = null;
  cachedMaxDate: number | null = null;
  cachedResult: FrameValue | SolError | null = null;
  width = 320;
  height = 200;

  constructor(init?: {
    label?: string;
    selectedColumn?: string;
    granularity?: TimelineGranularity;
    startDate?: number | null;
    endDate?: number | null;
  }) {
    super("Timeline");
    this.label = init?.label ?? "Timeline";
    if (init?.selectedColumn != null) this.selectedColumn = init.selectedColumn;
    if (init?.granularity && TIMELINE_GRANULARITIES.includes(init.granularity)) {
      this.granularity = init.granularity;
    }
    if (typeof init?.startDate === "number" && Number.isFinite(init.startDate)) this.startDate = init.startDate;
    if (typeof init?.endDate === "number" && Number.isFinite(init.endDate)) this.endDate = init.endDate;
    this.addInput("frame", frameIn("Frame"));
    this.addOutput("result", frameOut("Filtered"));
    this.addOutput("mask", logicalListOut("Mask"));
  }

  frameShape(outKey: string, ctx: FrameShapeContext): Shape | null {
    return outKey === "result" ? ctx.inputShape("frame") : null;
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as {
      result: FrameRef | FrameValue | SolError | null;
      mask: boolean[] | SolError | null;
    };
  }
}

/** What a control does: narrow the data by a column, hand on one of its wired options, or set a number. */
export type ControlKind = "filter" | "pick" | "number";
/** How it is drawn: a row of pills, a dropdown, a search field or a From/To range (a filter's only), or a slider or a
 *  dial (a number's only). */
export type ControlStyle = "pills" | "dropdown" | "search" | "range" | "slider" | "dial";

/** One control of a Controls card, as its popup sets it and a click on it (on the card or a Dashboard) picks. */
export interface ControlSpec {
  id: number;
  kind: ControlKind;
  style: ControlStyle;
  /** A filter's column; a search with none looks in every text column. */
  column?: string;
  label?: string;
  /** A filter's pills or dropdown may hold several picks at once. */
  multi?: boolean;
  picked?: SlicerCell[];
  query?: string;
  /** A range filter's ends, a date's as its serial; absent is open. */
  from?: number;
  to?: number;
  /** A number's setting. On a row of the Numbers table it is kept only once moved: absent, the table's own stands. */
  value?: number;
  /** A number's range and step; absent, they are worked out from its value. */
  min?: number;
  max?: number;
  step?: number;
  /** The Numbers table's row this number is for, by its name; absent, it was added by hand and has its own output. */
  row?: string;
}

/** The panel's id for a row of the Numbers table: a spec is made for the row only once it is moved or set up. */
export const NUMBER_ROW = "row:";

export class ControlsNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    data: "The table the filter controls narrow. Pick controls work without it. Add tables beside it, each with its own Filtered: a filter narrows every table that has its column and leaves the others whole.",
    controls: "The interactive controls panel, for display on a Dashboard.",
    numbers: "Two columns, a name and its number. Each row is a slider or a dial on the panel. Columns after those pass through.",
    values: "The \"Numbers\" table with every number as it's set on the panel. With no table, it's the numbers added in Edit Controls.",
  };
  static frameHints: Record<string, FrameHint> = {
    numbers: { columns: [
      { name: "Name", type: "string", cells: ["Rent", "Groceries", "Savings"] },
      { name: "Value", type: "number", cells: [1450, 600, 400] },
    ] },
  };
  label: string;
  controlList: ControlSpec[] = [];
  /** A pick's options arrive at their own rank: a list stays a list, where widening would lay it out as one row. */
  noWidenInputs = new Set<string>();
  cachedColumns: string[] = [];
  cachedResult: FrameRef | FrameValue | SolError | null = null;
  cachedChart: ChartValue | SolError | null = null;
  /** The next extra table's number: `data1`, `data2`… beside `data`. */
  nextInputId = 1;
  width = 260;
  height = 220;

  constructor(init?: { label?: string; controlList?: ControlSpec[]; valueKeys?: string[] }) {
    super("Controls");
    this.label = init?.label ?? "Controls";
    if (Array.isArray(init?.controlList)) this.controlList = init.controlList.map((c) => ({ ...c, picked: c.picked ? [...c.picked] : undefined }));
    this.addInput("data", frameIn("Data"));
    this.addOutput("data", frameOut("Filtered"));
    this.addInput("numbers", frameIn("Numbers"));
    for (const k of (init?.valueKeys ?? []).filter((k) => /^data\d+$/.test(k))) this.addTable(k);
    this.addOutput("controls", chartOut("Controls"));
    this.addOutput("values", frameOut("Values"));
    for (const c of this.controlList) this.addOwnSockets(c);
  }

  /** A table beside Data: its input and its own Filtered, numbered from 2 as the card shows them. */
  private addTable(key: string): void {
    const n = Number(key.slice(4));
    this.addInput(key, frameIn(`Data ${n + 1}`));
    this.addOutput(key, frameOut(`Filtered ${n + 1}`));
    this.nextInputId = Math.max(this.nextInputId, n + 1);
  }

  /** The extra tables' keys, in the order they were added. */
  tableKeys(): string[] {
    return Object.keys(this.inputs).filter((k) => /^data\d+$/.test(k));
  }

  addValueInput(): string {
    const key = `data${this.nextInputId}`;
    this.addTable(key);
    return key;
  }

  removeValueInput(key: string): void {
    this.removeInput(key);
    this.removeOutput(key);
  }

  /** A table's Filtered output goes with its input, Data's too, Values with Numbers; a pick's value goes with its Options. */
  pairedOutput(key: string): string | undefined {
    if (key === "numbers") return "values";
    if (key === "data" || /^data\d+$/.test(key)) return key;
    const pick = /^options(\d+)$/.exec(key);
    return pick ? `pick${pick[1]}` : undefined;
  }

  private addPickSockets(c: ControlSpec): void {
    this.addInput(`options${c.id}`, frameIn(c.label?.trim() || `Options ${c.id + 1}`));
    this.noWidenInputs.add(`options${c.id}`);
    this.addOutput(`pick${c.id}`, valueTypedOut(c.label?.trim() || `Choice ${c.id + 1}`));
  }

  /** A pick's options and value; a hand-made number's value. A table row's number leaves in Values alone. */
  private addOwnSockets(c: ControlSpec): void {
    if (c.kind === "pick") this.addPickSockets(c);
    else if (c.kind === "number" && c.row === undefined) this.addOutput(`number${c.id}`, numOut(c.label?.trim() || `Number ${c.id + 1}`));
  }

  /** A control's sockets follow its label. */
  relabel(c: ControlSpec): void {
    const name = c.label?.trim();
    const number = this.outputs[`number${c.id}`];
    if (number) number.label = name || `Number ${c.id + 1}`;
    const input = this.inputs[`options${c.id}`];
    const output = this.outputs[`pick${c.id}`];
    if (input) input.label = name || `Options ${c.id + 1}`;
    if (output) output.label = name || `Choice ${c.id + 1}`;
  }

  /** Adds a control; a pick brings its options input and its output, a number its output. */
  addControl(kind: ControlKind, column = ""): ControlSpec {
    const id = this.controlList.reduce((m, c) => Math.max(m, c.id + 1), 0);
    const c: ControlSpec = kind === "pick" ? { id, kind, style: "pills" }
      : kind === "number" ? { id, kind, style: "slider", value: 50, min: 0, max: 100, step: 1 }
      : { id, kind, style: "pills", column };
    this.controlList = [...this.controlList, c];
    this.addOwnSockets(c);
    return c;
  }

  /** Changes one number: a hand-made one by its id, a table row's by its panel id, which first takes a spec of its own.
   *  A row's spec left with nothing set goes, so an untouched row follows its table. */
  setNumber(id: number | string, change: Partial<Pick<ControlSpec, "value" | "style" | "min" | "max" | "step" | "label">>): void {
    const row = typeof id === "string" && id.startsWith(NUMBER_ROW) ? id.slice(NUMBER_ROW.length) : undefined;
    const at = this.controlList.findIndex((c) => c.kind === "number" && (row !== undefined ? c.row === row : c.row === undefined && String(c.id) === String(id)));
    if (at < 0 && row === undefined) return;
    const fresh = this.controlList.reduce((m, c) => Math.max(m, c.id + 1), 0);
    const next: ControlSpec = { ...(at >= 0 ? this.controlList[at] : { id: fresh, kind: "number", style: "slider", row }), ...change };
    const bare = row !== undefined && next.style !== "dial" && [next.value, next.min, next.max, next.step].every((v) => v === undefined);
    this.controlList = at < 0
      ? (bare ? this.controlList : [...this.controlList, next])
      : this.controlList.flatMap((c, i) => (i !== at ? [c] : bare ? [] : [next]));
  }

  /** Every table row's number back to its table's; the hand-made ones have nothing to go back to. */
  resetNumbers(): void {
    for (const c of this.controlList) if (c.kind === "number" && c.row !== undefined) this.setNumber(NUMBER_ROW + c.row, { value: undefined });
  }

  /** The socket keys a control's removal takes away, for the caller to prune their cables first. */
  socketsOf(id: number): string[] {
    return [`options${id}`, `pick${id}`, `number${id}`].filter((k) => this.inputs[k] || this.outputs[k]);
  }

  removeControl(id: number): void {
    this.controlList = this.controlList.filter((c) => c.id !== id);
    if (this.inputs[`options${id}`]) this.removeInput(`options${id}`);
    this.noWidenInputs.delete(`options${id}`);
    for (const k of [`pick${id}`, `number${id}`]) if (this.outputs[k]) this.removeOutput(k);
  }

  frameShape(outKey: string, ctx: FrameShapeContext): Shape | null {
    if (outKey === "values") return ctx.inputShape("numbers");
    return outKey === "data" || /^data\d+$/.test(outKey) ? ctx.inputShape(outKey) : null;
  }

  data(inputs: Record<string, unknown[] | undefined>) {
    return nodeOnCore(this, inputs) as Record<string, unknown>;
  }
}

export function parsePoints(text: string | undefined): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const line of (text ?? "").split("\n")) {
    const parts = line.split(",");
    if (parts.length < 2) continue;
    const x = parseFloat(parts[0]), y = parseFloat(parts[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
  }
  return out;
}

const trimNum = (v: number) => String(Number(v.toFixed(4)));

export function pointsToText(pts: ReadonlyArray<readonly [number, number]>): string {
  return pts.map(([x, y]) => `${trimNum(x)}, ${trimNum(y)}`).join("\n");
}

export function pointsToFrame(pts: ReadonlyArray<readonly [number, number]>): FrameValue {
  return {
    __frame: true,
    columns: [
      { name: "X", type: "number", values: pts.map((p) => p[0]) },
      { name: "Y", type: "number", values: pts.map((p) => p[1]) },
    ],
  };
}

export class PointPlotterNode extends GraphNode {
  label: string;
  pointsText = "";
  cachedResult: FrameValue | null = null;
  literals: Record<string, number> = { xmin: 0, xmax: 10, ymin: 0, ymax: 10 };
  width = 240;
  height = 280;

  constructor(init?: { label?: string; pointsText?: string; xmin?: number; xmax?: number; ymin?: number; ymax?: number }) {
    super("PointPlotter");
    this.label = init?.label ?? "Point Plotter";
    if (typeof init?.pointsText === "string") this.pointsText = init.pointsText;
    for (const k of ["xmin", "xmax", "ymin", "ymax"] as const) {
      if (typeof init?.[k] === "number") this.literals[k] = init[k]!;
    }
    this.addOutput("result", frameOut("Points"));
  }

  frameShape(): Shape {
    return shapeOfFrameValue(pointsToFrame([]));
  }

  data(inputs: Record<string, unknown[] | undefined> = {}) {
    return nodeOnCore(this, inputs) as { result: FrameValue };
  }
}

export function monotoneCubic(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  if (n === 0) return () => NaN;
  if (n === 1) return () => ys[0];
  const h: number[] = [], slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(xs[i + 1] - xs[i]);
    slope.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  }
  const m: number[] = new Array(n);
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / slope[i], b = m[i + 1] / slope[i];
    const s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * slope[i]; m[i + 1] = t * b * slope[i]; }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
    const t = (x - xs[lo]) / h[lo];
    const t2 = t * t, t3 = t2 * t;
    return ys[lo] * (2 * t3 - 3 * t2 + 1) + h[lo] * m[lo] * (t3 - 2 * t2 + t)
      + ys[lo + 1] * (-2 * t3 + 3 * t2) + h[lo] * m[lo + 1] * (t3 - t2);
  };
}

export function curvePoints(text: string | undefined): Array<[number, number]> {
  const sorted = [...parsePoints(text)].sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  for (const p of sorted) {
    if (out.length && out[out.length - 1][0] === p[0]) out[out.length - 1] = p;
    else out.push(p);
  }
  return out;
}

/** Kept pure so the component can render output rows without calling node.data(). */
export function sampleCurve(pointsText: string | undefined, xmin: number, xmax: number, samples: number): { values: number[]; xs: number[] } {
  const pts = curvePoints(pointsText);
  if (pts.length === 0) return { values: [], xs: [] };
  const n = clamp(Math.round(samples), 2, 1000);
  const f = monotoneCubic(pts.map((p) => p[0]), pts.map((p) => p[1]));
  const xs: number[] = [], values: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = xmin + ((xmax - xmin) * i) / (n - 1);
    xs.push(Number(x.toFixed(6)));
    const y = f(x);
    values.push(Number.isFinite(y) ? Number(y.toFixed(6)) : 0);
  }
  return { values, xs };
}

export function curveToFrame(xs: number[], values: number[]): FrameValue {
  return {
    __frame: true,
    columns: [
      { name: "X", type: "number", values: xs },
      { name: "Value", type: "number", values },
    ],
  };
}

export class CurveNode extends GraphNode {
  label: string;
  pointsText = "0, 0\n1, 1";
  cachedResult: FrameValue | null = null;
  literals: Record<string, number> = { xmin: 0, xmax: 1, ymin: 0, ymax: 1, samples: 32 };
  width = 240;
  height = 260;

  constructor(init?: { label?: string; pointsText?: string; xmin?: number; xmax?: number; ymin?: number; ymax?: number; samples?: number }) {
    super("Curve");
    this.label = init?.label ?? "Curve";
    if (typeof init?.pointsText === "string") this.pointsText = init.pointsText;
    for (const k of ["xmin", "xmax", "ymin", "ymax", "samples"] as const) {
      if (typeof init?.[k] === "number") this.literals[k] = init[k]!;
    }
    this.addOutput("result", frameOut("Curve"));
  }

  frameShape(): Shape {
    return shapeOfFrameValue(curveToFrame([], []));
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { result: FrameValue } {
    return nodeOnCore(this, inputs) as { result: FrameValue };
  }
}

export function parsePaintGrid(text: string | undefined, rows: number, cols: number): (number | null)[][] {
  const lines = (text ?? "").split("\n");
  const out: (number | null)[][] = [];
  for (let r = 0; r < rows; r++) {
    const cells = (lines[r] ?? "").split(",");
    const row: (number | null)[] = [];
    for (let c = 0; c < cols; c++) {
      const t = (cells[c] ?? "").trim();
      const n = Number(t);
      row.push(t !== "" && Number.isFinite(n) ? n : null);
    }
    out.push(row);
  }
  return out;
}

export function paintGridToText(grid: ReadonlyArray<ReadonlyArray<number | null>>): string {
  return grid.map((row) => row.map((c) => (c == null ? "" : trimNum(c))).join(",")).join("\n");
}

export const gridPainterDim = (v: number): number => clamp(Math.round(v), 1, 64);

export class GridPainterNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    result: "Unpainted cells read as null, not zero.",
  };
  label: string;
  tableText = "";
  literals: Record<string, number> = { rows: 6, cols: 8, brush: 1 };
  width = 240;
  height = 260;

  constructor(init?: { label?: string; tableText?: string; rows?: number; cols?: number; brush?: number }) {
    super("GridPainter");
    this.label = init?.label ?? "Grid Painter";
    if (typeof init?.tableText === "string") this.tableText = init.tableText;
    for (const k of ["rows", "cols", "brush"] as const) {
      if (typeof init?.[k] === "number") this.literals[k] = init[k]!;
    }
    this.addOutput("result", tableOut("Matrix"));
  }

  /** The size is saved clamped, so it is written here before the body reads it. */
  data(inputs: Record<string, unknown[] | undefined> = {}): { result: (number | null)[][] } {
    return nodeOnCore(this, inputs) as { result: (number | null)[][] };
  }
}
