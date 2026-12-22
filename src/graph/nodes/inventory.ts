// [[B15]] leanCore; the Inventory pack's simulator, tree/specs/computation/inventory-pack.md.
import { GraphNode } from "../graphModel";
import { nodeOnCore } from "../nodeOnCore";
import { frameOut, listIn, numIn, numListIn, numOut } from "./shared";
import type { FrameValue } from "../frame";
import type { SolError } from "../errorValue";
import type { Shape } from "../frameShape";
import type { FormatAnnotation } from "../formatAnnotationStore";

const PERCENT: FormatAnnotation = { format: "percent", unit: "none" };

/** What an order asks for: the same quantity every time, or whatever fills the stock to a level. */
export type OrderPolicy = "fixed" | "upto";
export const ORDER_POLICY_OPTIONS: { value: OrderPolicy; label: string }[] = [
  { value: "fixed", label: "Same every time" },
  { value: "upto", label: "Top up to a max" },
];

/** Demand past the stock on hand. */
export type OnStockout = "wait" | "lost";
export const STOCKOUT_OPTIONS: { value: OnStockout; label: string }[] = [
  { value: "wait", label: "Customers wait" },
  { value: "lost", label: "Customers leave" },
];

/** What Target measures when the card finds the reorder point. */
export type ServiceGoal = "filled" | "cycles";
export const SERVICE_GOAL_OPTIONS: { value: ServiceGoal; label: string }[] = [
  { value: "filled", label: "Demand met" },
  { value: "cycles", label: "Restocked in time" },
];

const pick = <T extends string>(v: unknown, options: { value: T }[]): T =>
  (options.some((o) => o.value === v) ? v : options[0]!.value) as T;

const AMOUNT_LABEL: Record<OrderPolicy, string> = { fixed: "Order quantity", upto: "Max stock" };

type Num = number | SolError | null;
interface SimulatorOut {
  days: FrameValue | SolError | null; reorder: Num; filled: Num; cycles: Num; average: Num; cost: Num;
}

export class InventorySimulatorNode extends GraphNode {
  /** Quantities share demand's unit and costs carry money ([[C25]] firstClassUnits). */
  unitAware = true;
  static socketDocs: Record<string, string> = {
    demand: "How many people wanted each period (a day, week, or month), oldest first. Use 0 when there was none.",
    lead: "How many periods a delivery takes, rounded up. Give it a list of past ones and each order takes the next.",
    point: "Reorder when stock drops to this, counting what's already on the way. Leave blank to find the lowest one that hits your target.",
    amount: "How much you order at a time, or the max you top up to. If one order won't get you above the reorder point, it orders two or more.",
    target: "The share to aim for when finding a reorder point: 0.95 is 95%. Edit Rules sets what it's a share of.",
    order_cost: "What it costs to place an order, such as shipping. Leave out the goods themselves.",
    holding: "What it costs to keep one unit in stock for one period.",
    shortage: "What each unit you're short costs you. Counted once, however long the customer waits.",
    review: "How many periods you go between stock checks. For daily demand, 1 is every day and 7 is once a week.",
    start: "What you start with. Leave blank to start full: the reorder point plus one order, or your max.",
    days: "What happened each period. Stock below 0 is what you owe customers who are waiting.",
    reorder: "The one you set, or the one it found.",
    filled: "The share of units you had when people wanted them (the fill rate).",
    cycles: "The share of deliveries that came before you ran out (the service level).",
    average: "How much you had in stock at the end of a period, on average.",
    cost: "Ordering, storage, and shortages added up, not the goods themselves. Blank until you set a cost.",
  };

  label: string;
  mode: OrderPolicy;
  how: OnStockout;
  goal: ServiceGoal;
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
  width = 240;
  height = 560;

  constructor(init?: { label?: string; mode?: OrderPolicy; how?: OnStockout; goal?: ServiceGoal }) {
    super("InventorySimulator");
    this.label = init?.label ?? "Inventory Simulator";
    this.mode = pick(init?.mode, ORDER_POLICY_OPTIONS);
    this.how = pick(init?.how, STOCKOUT_OPTIONS);
    this.goal = pick(init?.goal, SERVICE_GOAL_OPTIONS);
    this.addInput("demand", listIn("Demand"));
    this.addInput("lead", numListIn("Lead time"));
    this.addInput("point", numIn("Reorder point"));
    this.addInput("amount", numIn(AMOUNT_LABEL[this.mode]));
    this.addInput("target", numIn("Target"));
    this.addInput("order_cost", numIn("Order cost"));
    this.addInput("holding", numIn("Holding cost"));
    this.addInput("shortage", numIn("Shortage cost"));
    this.addInput("review", numIn("Time between checks"));
    this.addInput("start", numIn("Starting stock"));
    this.addOutput("days", frameOut("Stock over time"));
    this.addOutput("reorder", numOut("Reorder point"));
    this.addOutput("filled", numOut("Demand met"));
    this.addOutput("cycles", numOut("Restocked in time"));
    this.addOutput("average", numOut("Average stock"));
    this.addOutput("cost", numOut("Total cost"));
  }

  setPolicy(next: OrderPolicy): void {
    this.mode = next;
    const amount = this.inputs.amount;
    if (amount) amount.label = AMOUNT_LABEL[next];
  }

  annotationFor(outKey: string): FormatAnnotation | undefined {
    return outKey === "filled" || outKey === "cycles" ? PERCENT : undefined;
  }

  frameShape(outKey: string): Shape | null {
    if (outKey !== "days") return null;
    return { columns: ["Period", "Received", "Ordered", "Demand", "Short", "Stock", "On Order"].map((name) => ({ name, type: "number" as const })) };
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): SimulatorOut {
    return nodeOnCore(this, inputs) as unknown as SimulatorOut;
  }
}
