// [[B15]] leanCore; the Distribution Planning pack, tree/specs/computation/distribution-pack.md.
import { GraphNode } from "../graphModel";
import { nodeOnCore } from "../nodeOnCore";
import { chartOut, dateIn, frameIn, frameOut, numIn, numOut, strIn, strListIn, strOut } from "./shared";
import { LEFT_OUT, setting } from "../inputRoles";
import type { ChartValue } from "../chartValue";
import type { ChartOptions } from "./chartOptions";
import type { FrameValue } from "../frame";
import type { SolError } from "../errorValue";
import type { Shape } from "../frameShape";
import type { FrameHint } from "../frameHint";
import { csvList, type FrameShapeContext } from "./frameShapeHook";
import type { ColumnPickerSpec } from "./columnPickerHook";

type Table = FrameValue | SolError | null;
type Count = number | SolError | null;
type Col = { name: string; type: "string" | "number" | "date" };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const cols = (type: Col["type"], ...names: string[]): Col[] => names.map((name) => ({ name, type }));

/** The sockets naming a column of each table, in the cards' order. */
export const NEED_COLUMNS = ["location", "needBy", "shipDays", "notItems"];
export const STOCK_COLUMNS = ["stockItem", "inStock", "safety", "lead"];
export const PURCHASE_COLUMNS = ["purchaseItem", "purchaseQuantity", "purchaseDay"];
export const SHIPMENT_COLUMNS = ["shipTo", "shipItem", "shipQuantity", "arrived"];

/** What the core adds to each table, as it names them (`nodes/distribution_plan.rs`). */
const PLAN_COLUMNS: Col[] = [
  ...cols("string", "Item"), ...cols("number", "Quantity"),
  ...cols("string", "Status"), ...cols("number", "On Site", "On the Way", "To Send", "On Order", "To Order"),
  ...cols("date", "Send By", "Order By", "Earliest Arrival"),
];
const LOCATION_STATUS_COLUMNS: Col[] = [
  ...cols("string", "Status"), ...cols("date", "Earliest Ready"), ...cols("string", "Waiting On"),
  ...cols("number", "Share On Site", "Items", "On Site", "On the Way", "To Send", "On Order", "To Order", "At Risk", "Late"),
  ...cols("date", "Send By", "Order By"),
];
const ORDER_COLUMNS: Col[] = [...cols("number", "Order Quantity"), ...cols("date", "Order By"), ...cols("number", "Locations")];

type PlanAnswer = { plan: Table; locations: Table; orders: Table; complete: Count; atRisk: Count; late: Count };

export class DistributionPlanNode extends GraphNode {
  unitAware = true;
  static inputRoles = { shipping: setting(7), cushion: setting(14), today: setting(LEFT_OUT, "today") };
  static socketDocs: Record<string, string> = {
    needs: "One row per location with the day it needs everything, and a column per item with how many it gets. Leave a cell blank if a location doesn't need that item.",
    stock: "What's in your warehouse, one row per item. Leave out what you've already sent. Without this table, everything not shipped yet counts as still to order.",
    shipments: "What you've sent to each location so far, one row per item per shipment.",
    needBy: "The day the location has to have everything.",
    shipDays: "How many days shipping takes to that location, for ones far away or getting rush shipping. A blank one takes the usual \"Shipping time (days)\".",
    notItems: "Number columns that aren't items, such as Latitude or Seats. Every other number column is an item.",
    safety: "How many to always keep in the warehouse for surprises, on top of what your locations need. When it runs low, the \"Order list\" buys it back.",
    purchases: "What you've ordered that hasn't come in yet, one row per item per order. When an order comes in, delete its row and add it to \"Warehouse Stock\".",
    purchaseDay: "The day the supplier says it'll reach your warehouse. If they push it back, change it in that table and the plan catches up.",
    lead: "How many days it takes to get more. A blank one counts as 0.",
    arrived: "The day it got there, or the day you expect it to. A blank one is still on the way. Without this column, everything shipped counts as arrived.",
    shipping: "How many days it takes to get from your warehouse to a location. If it's different for some of them, give those their own number with a \"Shipping days\" column.",
    cushion: "How many days before the \"Need-by day\" everything should already be there, in case something slips. Storing things early is usually a lot cheaper than being late.",
    today: "The day to plan from. It's today if left empty.",
    plan: "Every item for every location, soonest first, with where it is now and when to send or order it.",
    locations: "One row per location: its status, the soonest it can have everything if you act today, what it's waiting on, and how many items are on site, on the way, to send or to order.",
    orders: "What to buy, added up over every location and your safety stock, with the day to order it by.",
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
    ] },
    purchases: { columns: [
      { name: "Item", type: "string", cells: ["Printer", "Desk", "Forklift"] },
      { name: "Quantity", type: "number", cells: [3, 10, 1] },
      { name: "Arrival", type: "date", cells: [46080, 46090, 46110] },
    ] },
    shipments: { columns: [
      { name: "Location", type: "string", cells: ["Riverside", "Riverside", "Oak Hill"] },
      { name: "Item", type: "string", cells: ["Desk", "Printer", "Desk"] },
      { name: "Quantity", type: "number", cells: [4, 1, 2] },
      { name: "Arrived", type: "date", cells: [46085, 46092, 46099] },
    ] },
  };

  label: string;
  literals: Record<string, number> = {};
  stringLiterals: Record<string, string> = {};
  cachedResult: Table = null;
  cachedLocations: Table = null;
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
  plotNames: string[] | null = null;
  plotDates: Array<number | null> | null = null;
  /** Seven counts of items per drawn location, in the statuses' order. */
  plotCounts: number[] | null = null;
  width = 340;
  height = 520;

  constructor(init?: { label?: string }) {
    super("DistributionPlan");
    this.label = init?.label ?? "Distribution Plan";
    this.addInput("needs", frameIn("Location Needs"));
    this.addInput("location", strIn("Location"));
    this.addInput("needBy", strIn("Need-by day"));
    this.addInput("shipDays", strIn("Shipping days"));
    this.addInput("notItems", strListIn("Non-item columns"));
    this.addInput("stock", frameIn("Warehouse Stock"));
    this.addInput("stockItem", strIn("Item in stock"));
    this.addInput("inStock", strIn("In stock"));
    this.addInput("safety", strIn("Safety stock"));
    this.addInput("lead", strIn("Lead time (days)"));
    this.addInput("purchases", frameIn("Supplier Orders"));
    this.addInput("purchaseItem", strIn("Item ordered"));
    this.addInput("purchaseQuantity", strIn("Quantity ordered"));
    this.addInput("purchaseDay", strIn("Supplier arrival day"));
    this.addInput("shipments", frameIn("Shipments"));
    this.addInput("shipTo", strIn("Shipped to"));
    this.addInput("shipItem", strIn("Item shipped"));
    this.addInput("shipQuantity", strIn("Quantity shipped"));
    this.addInput("arrived", strIn("Arrival day"));
    this.addInput("shipping", numIn("Shipping time (days)"));
    this.addInput("cushion", numIn("Early arrival (days)"));
    this.addInput("today", dateIn("Plan date"));
    this.addOutput("plan", frameOut("Plan"));
    this.addOutput("locations", frameOut("Location status"));
    this.addOutput("orders", frameOut("Order list"));
    this.addOutput("complete", numOut("Complete locations"));
    this.addOutput("atRisk", numOut("At-risk locations"));
    this.addOutput("late", numOut("Late locations"));
  }

  columnPickers(): ColumnPickerSpec[] {
    return [
      ...NEED_COLUMNS.map((key): ColumnPickerSpec => ({ key, frameInput: "needs", ...(key === "notItems" && { only: "number" }) })),
      ...STOCK_COLUMNS.map((key) => ({ key, frameInput: "stock" })),
      ...PURCHASE_COLUMNS.map((key) => ({ key, frameInput: "purchases" })),
      ...SHIPMENT_COLUMNS.map((key) => ({ key, frameInput: "shipments" })),
    ];
  }

  frameShape(outKey: string, ctx: FrameShapeContext): Shape | null {
    const needs = ctx.inputShape("needs");
    if (!needs) return null;
    const keep = (from: Shape, added: Col[]) => ({ ...from, columns: [...from.columns.filter((c) => !added.some((a) => same(a.name, c.name))), ...added] });
    const named = (key: string, usual: string) => (this.stringLiterals[key] ?? "").trim() || usual;
    if (outKey === "plan") {
      if (ctx.wired("notItems")) return null;
      const kept = [named("location", "Location"), named("needBy", "Need By"), named("shipDays", ""), ...csvList(this.stringLiterals.notItems)];
      const columns = needs.columns.filter((c) => c.type !== "number" || kept.some((k) => same(k, c.name)));
      return keep({ ...needs, columns }, PLAN_COLUMNS);
    }
    if (outKey === "locations") {
      return { ...needs, columns: [
        ...cols("string", named("location", "Location")), ...cols("date", named("needBy", "Need By")), ...LOCATION_STATUS_COLUMNS,
      ] };
    }
    if (outKey !== "orders") return null;
    const stock = ctx.inputShape("stock");
    return stock ? keep(stock, ORDER_COLUMNS) : { ...needs, columns: [...cols("string", "Item"), ...ORDER_COLUMNS] };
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
    before: "The \"Plan\" from the \"Distribution Plan\" you're on now.",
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
  ] }]));

  label: string;
  stringLiterals: Record<string, string> = {};
  cachedResult: Table = null;
  cachedSummary: string | SolError | null = null;
  /** A sentence per changed location, and its status before and after as `SUPPLY_STATUSES` numbers them, blank where it isn't in that plan. */
  cachedLines: string[] | null = null;
  cachedOld: Array<number | null> | null = null;
  cachedNew: Array<number | null> | null = null;
  width = 340;
  height = 260;

  constructor(init?: { label?: string }) {
    super("PlanChanges");
    this.label = init?.label ?? "Plan Changes";
    this.addInput("before", frameIn("Old Plan"));
    this.addInput("after", frameIn("New Plan"));
    this.addInput("location", strIn("Location"));
    this.addInput("needBy", strIn("Need-by day"));
    this.addOutput("changes", frameOut("Changes"));
    this.addOutput("summary", strOut("Summary"));
  }

  columnPickers(): ColumnPickerSpec[] {
    return ["location", "needBy"].map((key) => ({ key, frameInput: "before" }));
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
    plan: "The \"Plan\" from \"Distribution Plan\". Filter it first to show one year, region or type.",
    status: "Where each item is: Late, At risk, To order, On order, To send, On the way or On site.",
    onSite: "How many the location already has.",
    options: "key=value pairs separated by semicolons, or a Chart Builder. Reads title and fontsize.",
  };
  static frameHints: Record<string, FrameHint> = {
    plan: { columns: [
      { name: "Location", type: "string", cells: ["Riverside", "Riverside", "Oak Hill"] },
      { name: "Need By", type: "date", cells: [46096, 46096, 46127] },
      { name: "Item", type: "string", cells: ["Desk", "Printer", "Desk"] },
      { name: "Quantity", type: "number", cells: [4, 1, 6] },
      { name: "Status", type: "string", cells: ["On site", "On the way", "To order"] },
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
    this.addInput("location", strIn("Location"));
    this.addInput("needBy", strIn("Need-by day"));
    this.addInput("item", strIn("Item"));
    this.addInput("quantity", strIn("Quantity"));
    this.addInput("status", strIn("Status"));
    this.addInput("onSite", strIn("On site"));
    this.addInput("options", strIn("Options"));
    this.addOutput("chart", chartOut("Chart"));
  }

  columnPickers(): ColumnPickerSpec[] {
    return ["location", "needBy", "item", "quantity", "status", "onSite"].map((key) => ({ key, frameInput: "plan" }));
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { chart: ChartValue | SolError } {
    return nodeOnCore(this, inputs) as { chart: ChartValue | SolError };
  }
}
