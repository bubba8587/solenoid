// [[B15]] leanCore; the Distribution Planning pack, tree/specs/computation/distribution-pack.md.
import { GraphNode } from "../graphModel";
import { nodeOnCore } from "../nodeOnCore";
import { chartOut, dateIn, frameIn, frameOut, numIn, numOut, strIn } from "./shared";
import { LEFT_OUT, setting } from "../inputRoles";
import type { ChartValue } from "../chartValue";
import type { ChartOptions } from "./chartOptions";
import type { FrameValue } from "../frame";
import type { SolError } from "../errorValue";
import type { Shape } from "../frameShape";
import type { FrameHint } from "../frameHint";
import type { FrameShapeContext } from "./frameShapeHook";
import type { ColumnPickerSpec } from "./columnPickerHook";

type Table = FrameValue | SolError | null;
type Count = number | SolError | null;
type Col = { name: string; type: "string" | "number" | "date" };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const cols = (type: Col["type"], ...names: string[]): Col[] => names.map((name) => ({ name, type }));

/** The sockets naming a column of each table, in the cards' order. */
export const LOCATION_COLUMNS = ["location", "type"];
export const KIT_COLUMNS = ["item", "quantity", "goesTo"];
export const NEED_COLUMNS = ["location", "needBy", "item", "quantity"];
export const STOCK_COLUMNS = ["stockItem", "inStock", "onOrder", "lead"];
export const SHIPMENT_COLUMNS = ["shipTo", "shipItem", "shipQuantity", "arrived"];

/** What the core adds to each table, as it names them (`nodes/distribution_plan.rs`). */
const PLAN_COLUMNS: Col[] = [
  ...cols("string", "Status"), ...cols("number", "On Site", "On the Way", "To Send", "On Order", "To Order"),
  ...cols("date", "Send By", "Order By"),
];
const LOCATION_STATUS_COLUMNS: Col[] = [
  ...cols("string", "Status"),
  ...cols("number", "Share On Site", "Items", "On Site", "On the Way", "To Send", "On Order", "To Order", "At Risk", "Late"),
  ...cols("date", "Send By", "Order By"),
];
const ORDER_COLUMNS: Col[] = [...cols("number", "Order Quantity"), ...cols("date", "Order By"), ...cols("number", "Locations")];

export class LocationNeedsNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    locations: "One row per location. Add a row when a new one comes along.",
    kit: "One row per item, with how many a location gets.",
    type: "What kind of location it is, such as Small or Large, if some get a different kit.",
    goesTo: "Who gets the item: a location type, or one location by name. If the cell is blank, every location gets it.",
    needs: "One row for every item every location needs. An item listed twice for a location is added up.",
  };
  static frameHints: Record<string, FrameHint> = {
    locations: { columns: [
      { name: "Location", type: "string", cells: ["Riverside", "Oak Hill", "Pine Bay"] },
      { name: "Need By", type: "date", cells: [46096, 46127, 46157] },
      { name: "Type", type: "string", cells: ["Small", "Large", "Small"] },
    ] },
    kit: { columns: [
      { name: "Item", type: "string", cells: ["Desk", "Printer", "Forklift"] },
      { name: "Quantity", type: "number", cells: [4, 1, 1] },
      { name: "Goes To", type: "string", cells: ["", "", "Large"] },
    ] },
  };

  label: string;
  stringLiterals: Record<string, string> = {};
  cachedResult: Table = null;
  /** Kit rows for a location or type that isn't in the locations table, shown when there are any. */
  cachedUnmatched: number | null = null;
  width = 240;
  height = 340;

  constructor(init?: { label?: string }) {
    super("LocationNeeds");
    this.label = init?.label ?? "Location Needs";
    this.addInput("locations", frameIn("Locations"));
    this.addInput("location", strIn("Location"));
    this.addInput("type", strIn("Location type"));
    this.addInput("kit", frameIn("Standard Kit"));
    this.addInput("item", strIn("Item"));
    this.addInput("quantity", strIn("Quantity"));
    this.addInput("goesTo", strIn("Goes to"));
    this.addOutput("needs", frameOut("Location needs"));
  }

  columnPickers(): ColumnPickerSpec[] {
    return [
      ...LOCATION_COLUMNS.map((key) => ({ key, frameInput: "locations" })),
      ...KIT_COLUMNS.map((key) => ({ key, frameInput: "kit" })),
    ];
  }

  frameShape(outKey: string, ctx: FrameShapeContext): Shape | null {
    const places = outKey === "needs" ? ctx.inputShape("locations") : null;
    const kit = ctx.inputShape("kit");
    if (!places || !kit) return null;
    const columns = [...places.columns];
    const goes = this.stringLiterals.goesTo ?? "";
    for (const col of kit.columns) {
      if (goes.trim() && same(col.name, goes)) continue;
      let name = col.name;
      while (columns.some((o) => same(o.name, name))) name = `${name} (kit)`;
      columns.push({ ...col, name });
    }
    return { ...places, columns };
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { needs: Table } {
    return nodeOnCore(this, inputs) as { needs: Table };
  }
}

type PlanAnswer = { plan: Table; locations: Table; orders: Table; complete: Count; atRisk: Count; late: Count };

export class DistributionPlanNode extends GraphNode {
  unitAware = true;
  static inputRoles = { shipping: setting(7), cushion: setting(14), today: setting(LEFT_OUT, "today") };
  static socketDocs: Record<string, string> = {
    needs: "One row for every item every location needs, with how many and by when. \"Location Needs\" makes this table from a standard kit.",
    stock: "What's in your warehouse, one row per item. Leave out what you've already sent. Without this table, everything not shipped yet counts as still to order.",
    shipments: "What you've sent to each location so far, one row per item per shipment.",
    needBy: "The day the location has to have it.",
    onOrder: "How many you've ordered that haven't reached the warehouse yet.",
    lead: "How many days it takes to get more. A blank one counts as 0.",
    arrived: "The day it got there, or the day you expect it to. A blank one is still on the way. Without this column, everything shipped counts as arrived.",
    shipping: "How many days it takes to get from your warehouse to a location.",
    cushion: "How many days before the \"Need-by day\" everything should already be there, in case something slips. Storing things early is usually a lot cheaper than being late.",
    today: "The day to plan from. It's today if left empty.",
    plan: "Every item for every location, soonest first, with where it is now and when to send or order it.",
    locations: "One row per location: how many items are on site, and how many are still on the way, to send or to order.",
    orders: "What to buy, added up over every location, with the day to order it by.",
    complete: "How many locations have everything they need.",
    atRisk: "How many locations have something past its \"Send By\" or \"Order By\" date that can still make it if you act now.",
    late: "How many locations are missing something that can't get there in time anymore.",
  };
  static frameHints: Record<string, FrameHint> = {
    needs: { columns: [
      { name: "Location", type: "string", cells: ["Riverside", "Riverside", "Oak Hill"] },
      { name: "Need By", type: "date", cells: [46096, 46096, 46127] },
      { name: "Item", type: "string", cells: ["Desk", "Printer", "Desk"] },
      { name: "Quantity", type: "number", cells: [4, 1, 6] },
    ] },
    stock: { columns: [
      { name: "Item", type: "string", cells: ["Desk", "Printer", "Forklift"] },
      { name: "In Stock", type: "number", cells: [5, 0, 1] },
      { name: "Lead Time", type: "number", cells: [3, 10, 30] },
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
    this.addInput("item", strIn("Item"));
    this.addInput("quantity", strIn("Quantity"));
    this.addInput("stock", frameIn("Warehouse Stock"));
    this.addInput("stockItem", strIn("Item in stock"));
    this.addInput("inStock", strIn("In stock"));
    this.addInput("onOrder", strIn("On order"));
    this.addInput("lead", strIn("Lead time (days)"));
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
      ...NEED_COLUMNS.map((key) => ({ key, frameInput: "needs" })),
      ...STOCK_COLUMNS.map((key) => ({ key, frameInput: "stock" })),
      ...SHIPMENT_COLUMNS.map((key) => ({ key, frameInput: "shipments" })),
    ];
  }

  frameShape(outKey: string, ctx: FrameShapeContext): Shape | null {
    const needs = ctx.inputShape("needs");
    if (!needs) return null;
    const keep = (from: Shape, added: Col[]) => ({ ...from, columns: [...from.columns.filter((c) => !added.some((a) => same(a.name, c.name))), ...added] });
    const named = (key: string, usual: string) => (this.stringLiterals[key] ?? "").trim() || usual;
    if (outKey === "plan") return keep(needs, PLAN_COLUMNS);
    if (outKey === "locations") {
      return { ...needs, columns: [
        ...cols("string", named("location", "Location")), ...cols("date", named("needBy", "Need By")), ...LOCATION_STATUS_COLUMNS,
      ] };
    }
    if (outKey !== "orders") return null;
    const stock = ctx.inputShape("stock");
    return stock ? keep(stock, ORDER_COLUMNS) : { ...needs, columns: [...cols("string", named("item", "Item")), ...ORDER_COLUMNS] };
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): PlanAnswer {
    return nodeOnCore(this, inputs) as PlanAnswer;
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
