// [[B15]] leanCore; the Distribution Planning pack, tree/specs/computation/distribution-pack.md.
import { GraphNode } from "../graphModel";
import { nodeOnCore } from "../nodeOnCore";
import { chartOut, dateIn, frameIn, frameOut, numIn, numOut, strIn, strOut } from "./shared";
import { LEFT_OUT, setting } from "../inputRoles";
import type { ChartValue } from "../chartValue";
import type { ChartOptions } from "./chartOptions";
import { makeHeaders, type FrameValue } from "../frame";
import type { SolError } from "../errorValue";
import type { Shape } from "../frameShape";
import type { FrameHint } from "../frameHint";
import type { FrameShapeContext } from "./frameShapeHook";

type Table = FrameValue | SolError | null;
type Count = number | SolError | null;
type Col = { name: string; type: "string" | "number" | "date" };

const cols = (type: Col["type"], ...names: string[]): Col[] => names.map((name) => ({ name, type }));

/** The columns of each table, as the core names them (`nodes/distribution_plan.rs`). */
const PLACE: Col[] = [...cols("string", "Location"), ...cols("date", "Need By")];
const PLAN_COLUMNS: Col[] = [
  ...PLACE, ...cols("string", "Item"), ...cols("number", "Quantity"), ...cols("string", "Status"), ...cols("date", "Earliest Arrival"),
  ...cols("number", "On Site", "On the Way", "To Send", "On Order", "To Order"), ...cols("date", "Send By", "Order By"),
];
const LOCATION_STATUS_COLUMNS: Col[] = [
  ...PLACE, ...cols("string", "Status"), ...cols("date", "Earliest Ready"), ...cols("string", "Waiting On"),
  ...cols("number", "Share On Site", "Items", "On Site", "On the Way", "To Send", "On Order", "To Order", "At Risk", "Late"),
  ...cols("date", "Send By", "Order By"),
];
const SEND_COLUMNS: Col[] = [...cols("string", "Location", "Item"), ...cols("number", "Quantity"), ...cols("date", "Arrival", "Send By", "Need By")];
const ORDER_COLUMNS: Col[] = [
  ...cols("string", "Item"), ...cols("number", "Order Quantity"), ...cols("date", "Arrival", "Order By"), ...cols("string", "Needed For"),
];
/** How many columns the plan reads off the stock table; the rest go along to the order list. */
const STOCK_READ = 4;

/** What "Warehouse Stock" counts: what's there now, or what was there before any of the shipments. */
export type StockCount = "after" | "before";
export const STOCK_COUNT_OPTIONS: { value: StockCount; label: string; title: string }[] = [
  { value: "after", label: "Stock after shipments", title: "\"Warehouse Stock\" is what's there right now. When something goes out, you change the number yourself." },
  { value: "before", label: "Stock before shipments", title: "\"Warehouse Stock\" is what you had before any of the \"Shipments\" went out. The plan takes them off for you." },
];

type PlanAnswer = { plan: Table; locations: Table; sends: Table; orders: Table; complete: Count; atRisk: Count; late: Count };

export class DistributionPlanNode extends GraphNode {
  unitAware = true;
  static inputRoles = { shipping: setting(7), cushion: setting(14), window: setting(90), today: setting(LEFT_OUT, "today") };
  static socketDocs: Record<string, string> = {
    needs: "The location, the day it needs everything, then a column for each item with how many it gets. Leave a cell blank if a location doesn't need that item.",
    stock: "The item, how many are in your warehouse, how many days it takes to get more, and how many to always keep for surprises (safety stock). Leave the last two blank if you don't need them. Any columns after those, such as a supplier or a price, come along to the \"Order list\".",
    purchases: "What you've ordered that hasn't come in yet: the item, how many, and the day the supplier says it'll arrive. If they push it back, change the day. Once it's in, delete the row and add it to \"Warehouse Stock\".",
    shipments: "What you've sent so far: the location, the item, how many, and the day it got there or should get there. A blank day is still on the way. With no day column, everything sent counts as arrived. Things a supplier sends straight to a location go here too.",
    shipTimes: "The location and how many days shipping there takes, for any that aren't the usual \"Shipping time (days)\", such as far ones or rush shipping.",
    shipping: "How many days it takes to get from your warehouse to a location.",
    cushion: "How many days before a location needs it everything should already be there, in case something slips. Storing things early is usually a lot cheaper than being late.",
    window: "Orders for the same item due within this many days of each other go in together. A bigger number means fewer, bigger orders.",
    today: "The day to plan from. It's today if left empty.",
    plan: "Every item for every location, soonest first, with where it is now and when to send or order it.",
    locations: "One row per location: its status, the soonest it can have everything if you act today, what it's waiting on, and how many items are on site, on the way, to send or to order.",
    sends: "What's in your warehouse and ready to go, soonest first. Once something goes out, add it to \"Shipments\", which takes the same first four columns.",
    orders: "What to buy and the day to order it by, soonest first, with the day it'll arrive and who it's for. Once you've ordered it, add it to \"Supplier Orders\", which takes the same first three columns.",
    complete: "How many locations have everything they need.",
    atRisk: "How many locations have something past its \"Send By\" or \"Order By\" date that can still make it if you act now.",
    late: "How many locations are missing something that can't get there in time anymore.",
  };
  static frameHints: Record<string, FrameHint> = {
    needs: { columns: [
      { name: "Location", type: "string", cells: ["Riverside", "Oak Hill", "Pine Bay"] },
      { name: "Need By", type: "date", cells: [46096, 46127, 46157] },
      { name: "Desk", type: "number", cells: [4, 6, 4] },
      { name: "Printer", type: "number", cells: [1, 2, 1] },
    ] },
    stock: { columns: [
      { name: "Item", type: "string", cells: ["Desk", "Printer", "Forklift"] },
      { name: "In Stock", type: "number", cells: [5, 0, 1] },
      { name: "Lead Time", type: "number", cells: [3, 10, 30] },
      { name: "Safety Stock", type: "number", cells: [4, 1, 0] },
    ] },
    purchases: { columns: [
      { name: "Item", type: "string", cells: ["Printer", "Desk", "Forklift"] },
      { name: "Quantity", type: "number", cells: [3, 10, 1] },
      { name: "Arrival", type: "date", cells: [46080, 46090, 46110] },
    ] },
    shipTimes: { columns: [
      { name: "Location", type: "string", cells: ["Pine Bay", "Harbor", "Mesa"] },
      { name: "Days", type: "number", cells: [12, 2, 9] },
    ] },
    shipments: { columns: [
      { name: "Location", type: "string", cells: ["Riverside", "Riverside", "Oak Hill"] },
      { name: "Item", type: "string", cells: ["Desk", "Printer", "Desk"] },
      { name: "Quantity", type: "number", cells: [4, 1, 2] },
      { name: "Arrived", type: "date", cells: [46085, 46092, 46099] },
    ] },
  };

  label: string;
  counted: StockCount;
  literals: Record<string, number> = {};
  cachedResult: Table = null;
  cachedLocations: Table = null;
  cachedSends: Table = null;
  cachedOrders: Table = null;
  cachedComplete: Count = null;
  cachedAtRisk: Count = null;
  cachedLate: Count = null;
  /** Shipments of something no location needs, and needed items the stock table doesn't list, shown when there are any. */
  cachedUnmatched: number | null = null;
  cachedUnstocked: number | null = null;
  /** Locations with no amounts filled in, which would otherwise be missing from the plan without a word. */
  cachedEmpty: number | null = null;
  /** Supplier orders past their arrival day, and ones with no arrival day, which the plan can only guess at. */
  cachedOverdue: number | null = null;
  cachedUndated: number | null = null;
  /** Shipping times for a location nobody needs anything at, and supplier orders for an item no other table has: most likely misspelled. */
  cachedUntimed: number | null = null;
  cachedUnasked: number | null = null;
  /** Items with more sent than there were, with the stock counted before shipments. */
  cachedOversent: number | null = null;
  plotNames: string[] | null = null;
  plotDates: Array<number | null> | null = null;
  /** Seven counts of items per drawn location, in the statuses' order. */
  plotCounts: number[] | null = null;
  width = 340;
  height = 520;

  constructor(init?: { label?: string; counted?: StockCount }) {
    super("DistributionPlan");
    this.label = init?.label ?? "Distribution Plan";
    this.counted = init?.counted === "before" ? "before" : "after";
    this.addInput("needs", frameIn("Location Needs"));
    this.addInput("stock", frameIn("Warehouse Stock"));
    this.addInput("purchases", frameIn("Supplier Orders"));
    this.addInput("shipments", frameIn("Shipments"));
    this.addInput("shipTimes", frameIn("Shipping Times"));
    this.addInput("shipping", numIn("Shipping time (days)"));
    this.addInput("cushion", numIn("Early arrival (days)"));
    this.addInput("window", numIn("Order window (days)"));
    this.addInput("today", dateIn("Plan date"));
    this.addOutput("plan", frameOut("Plan"));
    this.addOutput("locations", frameOut("Location status"));
    this.addOutput("sends", frameOut("Shipping list"));
    this.addOutput("orders", frameOut("Order list"));
    this.addOutput("complete", numOut("Complete locations"));
    this.addOutput("atRisk", numOut("At-risk locations"));
    this.addOutput("late", numOut("Late locations"));
  }

  frameShape(outKey: string, ctx: FrameShapeContext): Shape | null {
    const needs = ctx.inputShape("needs");
    if (!needs) return null;
    if (outKey === "plan") return { ...needs, columns: PLAN_COLUMNS };
    if (outKey === "locations") return { ...needs, columns: LOCATION_STATUS_COLUMNS };
    if (outKey === "sends") return { ...needs, columns: SEND_COLUMNS };
    if (outKey !== "orders") return null;
    const columns = [...ORDER_COLUMNS, ...(ctx.inputShape("stock")?.columns.slice(STOCK_READ) ?? [])];
    const names = makeHeaders(columns.map((c) => c.name), columns.length);
    return { ...needs, columns: columns.map((c, i) => ({ ...c, name: names[i]! })) };
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): PlanAnswer {
    return nodeOnCore(this, inputs) as PlanAnswer;
  }
}

/** What the core's changes table holds. */
const CHANGE_COLUMNS: Col[] = [
  ...cols("string", "Location", "Change"), ...cols("date", "Old Need By", "New Need By"), ...cols("string", "Old Status", "New Status"),
  ...cols("date", "Earliest Ready"), ...cols("string", "Waiting On"),
];

export class PlanChangesNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    before: "The \"Plan\" from the \"Distribution Plan\" you're on now, with its columns in the same order.",
    after: "The \"Plan\" from a second \"Distribution Plan\" with the changes in it.",
    changes: "One row per location that's different, worst news first. \"Side effect\" means nothing changed about that location, but it's better or worse off because of the others.",
    summary: "The same news in plain sentences, ready to send to someone.",
  };
  static frameHints: Record<string, FrameHint> = Object.fromEntries(["before", "after"].map((key) => [key, { columns: [
    { name: "Location", type: "string", cells: ["Riverside", "Riverside", "Oak Hill"] },
    { name: "Need By", type: "date", cells: key === "before" ? [46127, 46127, 46096] : [46096, 46096, 46127] },
    { name: "Item", type: "string", cells: ["Desk", "Printer", "Desk"] },
    { name: "Quantity", type: "number", cells: [4, 1, 6] },
    { name: "Status", type: "string", cells: key === "before" ? ["To order", "To order", "On site"] : ["At risk", "Late", "On site"] },
    { name: "Earliest Arrival", type: "date", cells: [46090, 46100, 46085] },
    { name: "On Site", type: "number", cells: [0, 0, 6] },
  ] }]));

  label: string;
  cachedResult: Table = null;
  cachedSummary: string | SolError | null = null;
  /** A sentence per changed location, and its status before and after as `SUPPLY_STATUSES` numbers them, blank where it isn't in that plan. */
  cachedLines: string[] | null = null;
  cachedOld: Array<number | null> | null = null;
  cachedNew: Array<number | null> | null = null;
  width = 340;
  height = 210;

  constructor(init?: { label?: string }) {
    super("PlanChanges");
    this.label = init?.label ?? "Plan Changes";
    this.addInput("before", frameIn("Old Plan"));
    this.addInput("after", frameIn("New Plan"));
    this.addOutput("changes", frameOut("Changes"));
    this.addOutput("summary", strOut("Summary"));
  }

  frameShape(outKey: string, ctx: FrameShapeContext): Shape | null {
    const plan = outKey === "changes" ? ctx.inputShape("before") : null;
    return plan && { ...plan, columns: CHANGE_COLUMNS };
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { changes: Table; summary: string | SolError | null } {
    return nodeOnCore(this, inputs) as { changes: Table; summary: string | SolError | null };
  }
}

export class LocationBoardNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    plan: "The \"Plan\" from \"Distribution Plan\". Filter it first to show one year or one item.",
    options: "key=value pairs separated by semicolons, or a Chart Builder. Reads title and fontsize.",
  };
  static frameHints: Record<string, FrameHint> = {
    plan: { columns: [
      { name: "Location", type: "string", cells: ["Riverside", "Riverside", "Oak Hill"] },
      { name: "Need By", type: "date", cells: [46096, 46096, 46127] },
      { name: "Item", type: "string", cells: ["Desk", "Printer", "Desk"] },
      { name: "Quantity", type: "number", cells: [4, 1, 6] },
      { name: "Status", type: "string", cells: ["On site", "On the way", "To order"] },
      { name: "Earliest Arrival", type: "date", cells: [46085, 46092, 46099] },
      { name: "On Site", type: "number", cells: [4, 0, 0] },
    ] },
  };

  label: string;
  stringLiterals: Record<string, string> = {};
  chartOptions: ChartOptions = {};
  cachedChart: ChartValue | SolError | null = null;
  width = 340;
  height = 420;

  constructor(init?: { label?: string }) {
    super("LocationBoard");
    this.label = init?.label ?? "Location Board";
    this.addInput("plan", frameIn("Plan"));
    this.addInput("options", strIn("Options"));
    this.addOutput("chart", chartOut("Chart"));
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { chart: ChartValue | SolError } {
    return nodeOnCore(this, inputs) as { chart: ChartValue | SolError };
  }
}
