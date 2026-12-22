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
  { value: "fixed", label: "Same amount every time" },
  { value: "upto", label: "Fill up to max stock" },
];

/** What happens to sales past the stock on hand. */
export type OnStockout = "wait" | "lost";
export const STOCKOUT_OPTIONS: { value: OnStockout; label: string }[] = [
  { value: "wait", label: "Customers wait" },
  { value: "lost", label: "Customers leave" },
];

/** What the target counts when the card finds the reorder point. */
export type ServiceGoal = "filled" | "cycles";
export const SERVICE_GOAL_OPTIONS: { value: ServiceGoal; label: string }[] = [
  { value: "filled", label: "Sales you had stock for" },
  { value: "cycles", label: "Restocked before running out" },
];

/** What one number in the sales list covers. It names the card's times; no answer changes. */
export type SalesPer = "day" | "week" | "month";
export const SALES_PER_OPTIONS: { value: SalesPer; label: string }[] = [
  { value: "day", label: "One day" },
  { value: "week", label: "One week" },
  { value: "month", label: "One month" },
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
  static socketDocs: Record<string, string> = {
    demand: "How many units you sold each day, week, or month, oldest first, including any you missed out on because you'd run out. Use 0 for none. \"Edit Rules\" sets whether it's days, weeks, or months.",
    lead: "How long an order takes to reach you (the lead time). Part of a day, week, or month counts as a whole one. Give it a list of past delivery times and each order uses the next one.",
    point: "When what you have plus what's on the way drops to this number, it's time to order more. Leave it blank to find the lowest one that keeps you in stock as often as you want.",
    amount: "How many you order at a time, or with \"Fill up to max stock\", the most you'd keep. If one order isn't enough to get back above the \"Reorder point\", it orders two or more.",
    target: "The share of the time you want to have enough, such as 0.95 for 95%. Only used when \"Reorder point\" is blank. \"Edit Rules\" sets how it's measured.",
    order_cost: "What you pay each time you order, such as shipping. Leave out the price of the goods.",
    holding: "What it costs to keep one unit on the shelf for one day, week, or month.",
    shortage: "What it costs you each time someone wants a unit and you don't have it. Counted once per unit, however long they wait.",
    review: "How often you look at your stock to see if it's time to order. In days, 1 is every day and 7 is once a week.",
    start: "How many you have before the first sale. Leave it blank to start fully stocked: the \"Reorder point\" plus one order, or your \"Max stock\".",
    days: "What you received and ordered, what customers wanted, and what was left. Stock below 0 is what you still owe customers who are waiting.",
    reorder: "When what you have plus what's on the way drops to this number, it's time to order more. It's the one you set, or the lowest one that kept you in stock as often as you wanted.",
    filled: "Out of everything people wanted, the share you had in stock right then (the fill rate).",
    cycles: "Out of all your restocks, the share that arrived before you ran out (the service level).",
    average: "How many you had left at the end of a day, week, or month, on average.",
    cost: "What you paid to order and store, plus what running out cost you. Leaves out the price of the goods. Blank until you fill in a cost.",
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
    this.addInput("amount", numIn(""));
    this.addInput("target", numIn("How often to be in stock"));
    this.addInput("order_cost", numIn("Cost to place an order"));
    this.addInput("holding", numIn(""));
    this.addInput("shortage", numIn("Cost per unit you're short"));
    this.addInput("review", numIn(""));
    this.addInput("start", numIn("Starting stock"));
    this.addOutput("days", frameOut(""));
    this.addOutput("reorder", numOut("Reorder point"));
    this.addOutput("filled", numOut("Sales you had stock for"));
    this.addOutput("cycles", numOut("Restocked before running out"));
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
    const named: Record<string, string> = {
      demand: `Units sold per ${per}`,
      lead: `Delivery time (${per}s)`,
      amount: this.mode === "upto" ? "Max stock" : "Order quantity",
      holding: `Cost to store a unit per ${per}`,
      review: `Check stock every (${per}s)`,
      days: `Stock ${per} by ${per}`,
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
    return { columns: [capital(this.salesPer), "You Received", "You Ordered", "Customers Wanted", "Ran Short By", "Stock Left", "On the Way"].map((name) => ({ name, type: "number" as const })) };
  }

  data(inputs: Record<string, unknown[] | undefined> = {}): SimulatorOut {
    return nodeOnCore(this, inputs) as unknown as SimulatorOut;
  }
}
