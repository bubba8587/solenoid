// [[B15]] leanCore; the Inventory pack's simulator, tree/specs/computation/inventory-pack.md.
import { GraphNode } from "../graphModel";
import { nodeOnCore } from "../nodeOnCore";
import { dateIn, frameIn, frameOut, listIn, numIn, numListIn, numListOut, numOut, strIn, type Quantity } from "./shared";
import { LEFT_OUT, rolesFrom, setting } from "../inputRoles";
import type { FrameValue } from "../frame";
import type { SolError } from "../errorValue";
import type { UnitCell } from "../unitValue";
import type { Shape } from "../frameShape";
import type { FrameHint } from "../frameHint";
import type { FrameShapeContext } from "./frameShapeHook";
import type { ColumnPickerSpec } from "./columnPickerHook";
import type { FormatAnnotation } from "../formatAnnotationStore";

const PERCENT: FormatAnnotation = { format: "percent", unit: "none" };

/** What an order asks for: the same quantity every time, or whatever fills the stock to a level. */
export type OrderPolicy = "fixed" | "upto";
export const ORDER_POLICY_OPTIONS: { value: OrderPolicy; label: string }[] = [
  { value: "fixed", label: "Fixed quantity" },
  { value: "upto", label: "Refill to max stock" },
];

/** What happens to sales past the stock on hand. */
export type OnStockout = "wait" | "lost";
export const STOCKOUT_OPTIONS: { value: OnStockout; label: string }[] = [
  { value: "wait", label: "Late sale" },
  { value: "lost", label: "Lost sale" },
];

/** What the target counts when the card finds the reorder point. */
export type ServiceGoal = "filled" | "cycles";
export const SERVICE_GOAL_OPTIONS: { value: ServiceGoal; label: string }[] = [
  { value: "filled", label: "Demand met" },
  { value: "cycles", label: "On-time restocks" },
];

/** What one number in the demand list covers. It names the card's times, and a time wired in with a unit converts to it. */
export type SalesPer = "day" | "week" | "month";
export const SALES_PER_OPTIONS: { value: SalesPer; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

const pick = <T extends string>(v: unknown, options: { value: T }[]): T =>
  (options.some((o) => o.value === v) ? v : options[0]!.value) as T;

const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

type Num = number | SolError | null;
interface SimulatorOut {
  days: FrameValue | SolError | null; reorder: Num; filled: Num; cycles: Num; average: Num; cost: Num;
}

export class InventorySimulatorNode extends GraphNode {
  /** Quantities share demand's unit and costs carry money ([[C25]] firstClassUnits). */
  unitAware = true;
  static inputRoles = {
    point: setting(LEFT_OUT, "lowest possible"),
    target: setting(0.95),
    max: setting(LEFT_OUT, "point + quantity"),
    review: setting(1),
    start: setting(LEFT_OUT, "full stock"),
  };
  static socketDocs: Record<string, string> = {
    demand: "How many units people wanted each day, week, or month, oldest first, counting any sales you missed because you'd run out.",
    lead: "How long an order takes to reach you, or a list of past lead times for the orders to use in turn.",
    point: "When what you have plus what's on the way drops to this number, it's time to order more.",
    amount: "How many you order at a time, such as the answer from Order Quantity (EOQ).",
    target: "The share of the time you want to have enough, such as 0.95 for 95%.",
    order_cost: "What you pay each time you order, such as shipping, leaving out the price of the goods.",
    holding: "What it costs to keep one unit on the shelf for one day, week, or month.",
    shortage: "What it costs you each time someone wants a unit and you don't have it.",
    max: "The most you'd keep, such as what fits on the shelf. It's only used with \"Refill to max stock\", and left blank, it's your reorder point plus one order quantity.",
    review: "How often you look at your stock to see if it's time to order: with days, 1 is every day and 7 is once a week.",
    start: "How many you have before the first sale.",
    days: "What you received and ordered, what customers wanted, and what was left, where stock below 0 is what you still owe.",
    reorder: "The reorder point you set, or the lowest one that reached your \"Target in-stock rate\".",
    filled: "Out of everything people wanted, the share you had in stock right then (the fill rate).",
    cycles: "Out of all your restocks, the share that arrived before you ran out (the service level).",
    average: "How many you had left at the end of a day, week, or month, on average.",
    cost: "What you paid to order and store, plus what running out cost you.",
  };

  label: string;
  mode: OrderPolicy;
  how: OnStockout;
  goal: ServiceGoal;
  salesPer: SalesPer;
  literals: Record<string, number> = {};
  cachedResult: FrameValue | SolError | null = null;
  cachedPoint: Num = null;
  cachedFilled: Num = null;
  cachedCycles: Num = null;
  cachedAverage: Num = null;
  cachedCost: Num = null;
  plotStock: Array<number | null> | null = null;
  plotShort: Array<number | null> | null = null;
  plotPoint: number | null = null;
  width = 340;
  height = 560;

  constructor(init?: { label?: string; mode?: OrderPolicy; how?: OnStockout; goal?: ServiceGoal; salesPer?: SalesPer }) {
    super("InventorySimulator");
    this.label = init?.label ?? "Inventory Simulator";
    this.mode = pick(init?.mode, ORDER_POLICY_OPTIONS);
    this.how = pick(init?.how, STOCKOUT_OPTIONS);
    this.goal = pick(init?.goal, SERVICE_GOAL_OPTIONS);
    this.salesPer = pick(init?.salesPer, SALES_PER_OPTIONS);
    this.addInput("demand", listIn(""));
    this.addInput("lead", numListIn(""));
    this.addInput("point", numIn("Reorder point"));
    this.addInput("amount", numIn("Order quantity"));
    this.addInput("target", numIn("Target in-stock rate"));
    this.addInput("order_cost", numIn("Cost per order"));
    this.addInput("holding", numIn(""));
    this.addInput("shortage", numIn("Shortage cost"));
    this.addInput("max", numIn("Max stock"));
    this.addInput("review", numIn(""));
    this.addInput("start", numIn("Starting stock"));
    this.addOutput("days", frameOut(""));
    this.addOutput("reorder", numOut("Reorder point"));
    this.addOutput("filled", numOut("Demand met"));
    this.addOutput("cycles", numOut("On-time restocks"));
    this.addOutput("average", numOut("Average stock"));
    this.addOutput("cost", numOut("Total cost, excluding goods"));
    this.relabel();
  }

  /** A rule changed: the sockets it names say the new thing. */
  setRules(next: { mode?: OrderPolicy; how?: OnStockout; goal?: ServiceGoal; salesPer?: SalesPer }): void {
    Object.assign(this, next);
    this.relabel();
  }

  private relabel(): void {
    const per = this.salesPer;
    const often = { day: "Daily", week: "Weekly", month: "Monthly" }[per];
    const named: Record<string, string> = {
      demand: `${often} demand`,
      lead: `Lead time (${per}s)`,
      holding: `${often} storage cost per unit`,
      review: `Check stock every [X] ${per}s`,
      days: `${often} stock`,
    };
    for (const [key, label] of Object.entries(named)) {
      const socket = this.inputs[key] ?? this.outputs[key];
      if (socket) socket.label = label;
    }
  }

  annotationFor(outKey: string): FormatAnnotation | undefined {
    return outKey === "filled" || outKey === "cycles" ? PERCENT : undefined;
  }

  frameShape(outKey: string): Shape | null {
    if (outKey !== "days") return null;
    return { columns: [capital(this.salesPer), "Units Received", "Units Ordered", "Demand", "Shortage", "Stock Left", "Stock on the Way"].map((name) => ({ name, type: "number" as const })) };
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): SimulatorOut {
    return nodeOnCore(this, inputs) as unknown as SimulatorOut;
  }
}

// The stock formulas' cards: each runs its functions, so a card and a formula give one answer ([[C17]] shareImpl), and a
// column of items answers an item at a time.

/** The shape demand over the lead time is taken to have ([[inventory-pack#The stock nodes and their functions]]). */
export type DemandDistribution = "normal" | "gamma";
export const DEMAND_DISTRIBUTION_OPTIONS: { value: DemandDistribution; label: string }[] = [
  { value: "normal", label: "Normal (steady sales)" },
  { value: "gamma", label: "Gamma (lumpy sales)" },
];

type Answer = Quantity | (number | UnitCell | SolError | null)[];

export class ReorderPointNode extends GraphNode {
  unitAware = true;
  static inputRoles = rolesFrom("REORDERPOINT", { in_stock_rate: 3, lead_time_stdev: 4 });
  static socketDocs: Record<string, string> = {
    demand_stdev: "How much demand varies from one day to the next.",
    lead_time: "How many days an order takes to reach you, plus half a day if you only check your stock once a day.",
    in_stock_rate: "The share of deliveries you want to arrive before you run out, such as 0.95 for 95% (the service level).",
    lead_time_stdev: "How many days the lead time varies by, or 0 if it's always the same.",
    reorder: "When what you have plus what's on the way drops to this number, it's time to order more.",
    safety: "The extra in the reorder point, kept so a busy week or a late delivery doesn't leave you short.",
  };

  label: string;
  literals: Record<string, number> = {};
  demandDistribution: DemandDistribution;
  cachedReorder: Answer = null;
  cachedSafety: Answer = null;
  width = 240;
  height = 300;

  constructor(init?: { label?: string; demandDistribution?: DemandDistribution }) {
    super("ReorderPoint");
    this.label = init?.label ?? "Reorder Point";
    this.demandDistribution = pick(init?.demandDistribution, DEMAND_DISTRIBUTION_OPTIONS);
    this.addInput("average_demand", numListIn("Average daily demand"));
    this.addInput("demand_stdev", numListIn("Daily demand standard deviation"));
    this.addInput("lead_time", numListIn("Lead time (days)"));
    this.addInput("in_stock_rate", numListIn("Target in-stock rate"));
    this.addInput("lead_time_stdev", numListIn("Lead time standard deviation"));
    this.addOutput("reorder", numListOut("Reorder point"));
    this.addOutput("safety", numListOut("Safety stock"));
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { reorder: Answer; safety: Answer } {
    return nodeOnCore(this, inputs) as { reorder: Answer; safety: Answer };
  }
}

export class OrderQuantityNode extends GraphNode {
  unitAware = true;
  static socketDocs: Record<string, string> = {
    order_cost: "What you pay each time you order, such as shipping, leaving out the price of the goods.",
    storage_cost: "What it costs to keep one unit on the shelf for a year.",
  };

  label: string;
  literals: Record<string, number> = {};
  cachedResult: Answer = null;
  width = 240;
  height = 200;

  constructor(init?: { label?: string }) {
    super("OrderQuantity");
    this.label = init?.label ?? "Order Quantity (EOQ)";
    this.addInput("demand", numListIn("Yearly demand"));
    this.addInput("order_cost", numListIn("Cost per order"));
    this.addInput("storage_cost", numListIn("Yearly storage cost per unit"));
    this.addOutput("result", numListOut("Order quantity"));
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { result: Answer } {
    return nodeOnCore(this, inputs) as { result: Answer };
  }
}

export class OneTimeOrderNode extends GraphNode {
  unitAware = true;
  static inputRoles = rolesFrom("ONETIMEORDER", { leftover_value: 4 });
  static socketDocs: Record<string, string> = {
    demand_stdev: "How far off your expected demand usually is.",
    leftover_value: "What you can still get for one you didn't sell.",
  };

  label: string;
  literals: Record<string, number> = {};
  cachedResult: Answer = null;
  width = 240;
  height = 240;

  constructor(init?: { label?: string }) {
    super("OneTimeOrder");
    this.label = init?.label ?? "One-Time Order (Newsvendor)";
    this.addInput("expected_demand", numListIn("Expected demand"));
    this.addInput("demand_stdev", numListIn("Demand standard deviation"));
    this.addInput("price", numListIn("Selling price"));
    this.addInput("cost", numListIn("Purchase cost"));
    this.addInput("leftover_value", numListIn("Leftover value"));
    this.addOutput("result", numListOut("Order quantity"));
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { result: Answer } {
    return nodeOnCore(this, inputs) as { result: Answer };
  }
}

/** The columns the order list adds after the products' own, as the core names them (`nodes/reorder.rs`). */
const ORDER_COLUMNS: { name: string; type: "string" | "number" | "date" }[] = [
  { name: "Status", type: "string" }, { name: "Daily Demand", type: "number" }, { name: "Days Left", type: "number" },
  { name: "Run-Out Date", type: "date" }, { name: "Reorder Point", type: "number" }, { name: "Order Date", type: "date" },
  { name: "Order Quantity", type: "number" }, { name: "Order Cost", type: "number" },
];

/** The sockets naming a column of each table, in the card's order. */
export const PRODUCT_COLUMNS = ["product", "stock", "lead", "incoming", "cost", "case"];
export const SALES_COLUMNS = ["soldProduct", "soldDate", "soldUnits"];

export class ReorderPlannerNode extends GraphNode {
  unitAware = true;
  static inputRoles = {
    target: setting(0.95),
    cover: setting(30),
    history: setting(LEFT_OUT, "all"),
    today: setting(LEFT_OUT, "last sale"),
  };
  static socketDocs: Record<string, string> = {
    products: "One row per product, with how many you have and how long a delivery takes.",
    sales: "One row per sale, like the export from a till or an online shop. Use a negative quantity for a return.",
    target: "How often you want a delivery to arrive before you run out, such as 0.95 for 95%.",
    cover: "How many days of sales each order should last once it's used up what you have.",
    history: "How many days back to look, such as 90 if sales have changed a lot since last year.",
    today: "The day you counted your stock, or the day of the last sale if left empty. Later sales are left out.",
    stock: "How many you have right now.",
    lead: "How many days a delivery takes to reach you.",
    incoming: "How many you've already ordered that haven't arrived.",
    cost: "What you pay for one.",
    case: "How many come in a case, so orders round up to full cases.",
    orders: "Your products with what to order today and when to order next, most urgent first.",
    count: "How many products to order today.",
    total: "What today's orders cost.",
  };
  static frameHints: Record<string, FrameHint> = {
    products: { columns: [
      { name: "Product", type: "string", cells: ["Helmet", "Bell", "Lock"] },
      { name: "In Stock", type: "number", cells: [38, 12, 60] },
      { name: "Lead Time", type: "number", cells: [10, 5, 21] },
    ] },
    sales: { columns: [
      { name: "Date", type: "date", cells: [46023, 46023, 46024] },
      { name: "Product", type: "string", cells: ["Helmet", "Bell", "Helmet"] },
      { name: "Quantity", type: "number", cells: [2, 1, 1] },
    ] },
  };

  label: string;
  literals: Record<string, number> = {};
  stringLiterals: Record<string, string> = {};
  cachedResult: FrameValue | SolError | null = null;
  cachedCount: Num = null;
  cachedTotal: Num = null;
  /** Products sold that aren't in the products table, shown when there are any. */
  cachedUnlisted: number | null = null;
  plotNames: string[] | null = null;
  plotLeft: Array<number | null> | null = null;
  plotLead: Array<number | null> | null = null;
  plotStatus: string[] | null = null;
  width = 340;
  height = 480;

  constructor(init?: { label?: string }) {
    super("ReorderPlanner");
    this.label = init?.label ?? "Reorder Planner";
    this.addInput("products", frameIn("Products"));
    this.addInput("product", strIn("Product"));
    this.addInput("stock", strIn("In stock"));
    this.addInput("lead", strIn("Lead time (days)"));
    this.addInput("incoming", strIn("On the way"));
    this.addInput("cost", strIn("Unit cost"));
    this.addInput("case", strIn("Case size"));
    this.addInput("sales", frameIn("Sales"));
    this.addInput("soldProduct", strIn("Product sold"));
    this.addInput("soldDate", strIn("Day of sale"));
    this.addInput("soldUnits", strIn("Quantity sold"));
    this.addInput("target", numIn("Target in-stock rate"));
    this.addInput("cover", numIn("Order coverage (days)"));
    this.addInput("history", numIn("Sales history (days)"));
    this.addInput("today", dateIn("Stock count date"));
    this.addOutput("orders", frameOut("Order list"));
    this.addOutput("count", numOut("Products to order"));
    this.addOutput("total", numOut("Order total"));
  }

  columnPickers(): ColumnPickerSpec[] {
    return [
      ...PRODUCT_COLUMNS.map((key) => ({ key, frameInput: "products" })),
      ...SALES_COLUMNS.map((key) => ({ key, frameInput: "sales" })),
    ];
  }

  frameShape(outKey: string, ctx: FrameShapeContext): Shape | null {
    const input = outKey === "orders" ? ctx.inputShape("products") : null;
    if (!input) return null;
    const added = new Set(ORDER_COLUMNS.map((c) => c.name.toLowerCase()));
    return { ...input, columns: [...input.columns.filter((c) => !added.has(c.name.trim().toLowerCase())), ...ORDER_COLUMNS] };
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): { orders: FrameValue | SolError | null; count: Num; total: Num } {
    return nodeOnCore(this, inputs) as { orders: FrameValue | SolError | null; count: Num; total: Num };
  }
}
