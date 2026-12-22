// [[B15]] leanCore, [[C79]] packActivationIsPresentation; tree/specs/computation/inventory-pack.md
import { InventorySimulatorNode } from "../nodeClasses";
import { NEXT_RELEASE } from "../release";
import { formulaNode, type FormulaPackEntry, type Pack } from "./packShared";
import { INVENTORY_PACK_FORMULAS } from "./inventoryFormulas";

// Catalog type strings must not change: saves and formula names key on them.
const PATH = ["Packs", "Inventory"];

const STOCK_VARS = {
  average_units_sold: "How many units you sell in an average day, week, or month",
  units_sold_stdev: "How much that varies from one day, week, or month to the next: the standard deviation",
  delivery_time: "How many days, weeks, or months an order takes to reach you. Add 0.5 if you only check stock once a day, week, or month, since you'll often notice a little late",
  in_stock_rate: "How often you want a delivery to arrive before you run out, such as 0.95 for 95% (the service level)",
  delivery_stdev: "How much the delivery time varies: the standard deviation. 0 if it's always the same",
};

export const INVENTORY_FORMULAS: FormulaPackEntry[] = [
  { type: "inv-safety-stock", label: "Safety Stock", expr: "SAFETYSTOCK(average_units_sold,units_sold_stdev,delivery_time,in_stock_rate,delivery_stdev)",
    varDescriptions: STOCK_VARS, literals: { in_stock_rate: 0.95, delivery_stdev: 0 },
    description: "Calculates how many extra to keep, so a busy week or a late delivery doesn't leave you short. Assumes most sales are close to the average, with highs and lows equally likely (a bell curve).",
    keywords: "buffer stock service level lead time variability cushion spare" },
  { type: "inv-reorder-point", label: "Reorder Point", expr: "REORDERPOINT(average_units_sold,units_sold_stdev,delivery_time,in_stock_rate,delivery_stdev)",
    varDescriptions: STOCK_VARS, literals: { in_stock_rate: 0.95, delivery_stdev: 0 },
    description: "Calculates when to order more: the stock you'll sell while you wait for a delivery, plus some extra to be safe. Assumes most sales are close to the average, with highs and lows equally likely (a bell curve). \"Inventory Simulator\" tests the answer on your real sales.",
    keywords: "rop when to order replenish min level trigger lead time service level" },
  { type: "inv-order-quantity", label: "Best Order Quantity (EOQ)", expr: "ORDERQUANTITY(units_sold,order_cost,storage_cost)",
    varDescriptions: {
      units_sold: "How many you sell in a year, or any other stretch of time",
      order_cost: "What you pay each time you order, such as shipping. Leave out the price of the goods",
      storage_cost: "What it costs to keep one unit on the shelf for that same stretch of time",
    },
    description: "Calculates the cheapest number to order at a time. Big orders cost more to store, and small ones mean paying for shipping more often.",
    keywords: "economic order quantity eoq wilson lot size batch how much to order" },
  { type: "inv-one-time-order", label: "One-Time Order (Newsvendor)", expr: "ONETIMEORDER(expected_units_sold,units_sold_stdev,price,cost,leftover_value)",
    varDescriptions: {
      expected_units_sold: "How many you expect to sell",
      units_sold_stdev: "How far off that usually is: the standard deviation",
      price: "What you sell one for",
      cost: "What you pay for one",
      leftover_value: "What you can still get for one you didn't sell. 0 if nothing",
    },
    literals: { leftover_value: 0 },
    description: "Calculates how many to buy when you only get one chance to order, like holiday or seasonal stock.",
    keywords: "newsvendor newsboy single period seasonal perishable fashion one time buy salvage" },
];

export const INVENTORY_PACK: Pack = {
  id: "inventory",
  seed: "pack-inventory",
  name: "Inventory",
  description: "When to order more stock, and how much. Four formulas work out the numbers, and \"Inventory Simulator\" tries your reorder point and order quantity on past sales.",
  builtin: true,
  defaultActive: false,
  group: "Analysis",
  nodes: [
    { path: PATH, entry: {
      type: "inventory-simulator", added: NEXT_RELEASE, label: "Inventory Simulator",
      description: "Plays back your past sales to show when you'd have run out, how much stock you'd have kept, and what it would have cost. If you don't know when to order more, it finds that for you.",
      create: () => new InventorySimulatorNode(), parity: false,
      keywords: "stock simulation replenishment min max s,q s,S policy backtest fill rate service level supply chain warehouse",
    } },
    ...INVENTORY_FORMULAS.map((f) => ({ path: PATH, entry: { ...formulaNode(f), added: NEXT_RELEASE } })),
  ],
  formulas: INVENTORY_PACK_FORMULAS,
};
