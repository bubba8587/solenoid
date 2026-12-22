// [[B15]] leanCore, [[C79]] packActivationIsPresentation; tree/specs/computation/inventory-pack.md
import { InventorySimulatorNode } from "../nodeClasses";
import { NEXT_RELEASE } from "../release";
import { formulaNode, type FormulaPackEntry, type Pack } from "./packShared";
import { INVENTORY_PACK_FORMULAS } from "./inventoryFormulas";

// Catalog type strings must not change: saves and formula names key on them.
const PATH = ["Packs", "Inventory"];

const STOCK_VARS = {
  demand: "How many you sell in an average day, week, or month",
  demand_sd: "How much that varies: its standard deviation",
  lead_time: "How long a delivery takes, in the same days, weeks, or months. Add 0.5 if you only check stock once per day, week, or month",
  service_level: "How often a delivery should arrive before you run out, such as 0.95",
  lead_time_sd: "How much the lead time varies: its standard deviation. 0 if it never does",
};

export const INVENTORY_FORMULAS: FormulaPackEntry[] = [
  { type: "inv-safety-stock", label: "Safety Stock", expr: "SAFETYSTOCK(demand,demand_sd,lead_time,service_level,lead_time_sd)",
    varDescriptions: STOCK_VARS, literals: { service_level: 0.95, lead_time_sd: 0 },
    description: "Calculates how much extra to keep, so a busy week or a late delivery doesn't leave you short. Assumes sales follow a bell curve.",
    keywords: "buffer stock service level lead time variability cushion" },
  { type: "inv-reorder-point", label: "Reorder Point", expr: "REORDERPOINT(demand,demand_sd,lead_time,service_level,lead_time_sd)",
    varDescriptions: STOCK_VARS, literals: { service_level: 0.95, lead_time_sd: 0 },
    description: "Calculates how low stock can get before you reorder: what you'll sell while you wait, plus safety stock. Assumes sales follow a bell curve, so test it on your real sales in Inventory Simulator.",
    keywords: "rop when to order replenish min level trigger" },
  { type: "inv-eoq", label: "Order Quantity (EOQ)", expr: "EOQ(demand,order_cost,holding_cost)",
    varDescriptions: {
      demand: "How many you sell in a year, or any other stretch of time",
      order_cost: "What each order costs to place, whatever its size",
      holding_cost: "What it costs to keep one in stock for that same stretch",
    },
    description: "Calculates the cheapest order size. Bigger orders save on ordering, smaller ones save on storage.",
    keywords: "economic order quantity wilson lot size batch how much to order" },
  { type: "inv-newsvendor", label: "One-Time Order (Newsvendor)", expr: "NEWSVENDOR(demand,demand_sd,price,cost,salvage)",
    varDescriptions: {
      demand: "How many you expect to sell",
      demand_sd: "How far off that could be: its standard deviation",
      price: "What you sell one for",
      cost: "What you pay for one",
      salvage: "What you can still get for a leftover. 0 if nothing",
    },
    literals: { salvage: 0 },
    description: "Calculates how many to buy when you only get one shot, like seasonal stock that loses value once the season ends.",
    keywords: "newsboy single period seasonal perishable fashion one time buy" },
];

export const INVENTORY_PACK: Pack = {
  id: "inventory",
  seed: "pack-inventory",
  name: "Inventory",
  description: "When to reorder and how much: safety stock, reorder points, order quantities, one-time buys, and a simulator to try them on past sales.",
  builtin: true,
  defaultActive: false,
  group: "Analysis",
  nodes: [
    { path: PATH, entry: {
      type: "inventory-simulator", added: NEXT_RELEASE, label: "Inventory Simulator",
      description: "Plays back past sales to show when you'd have run out, how much stock you'd have carried, and what it would have cost. Finds the lowest reorder point that hits your target if you don't set one.",
      create: () => new InventorySimulatorNode(), parity: false,
      keywords: "stock simulation replenishment min max s,q s,S policy backtest fill rate service level supply chain warehouse",
    } },
    ...INVENTORY_FORMULAS.map((f) => ({ path: PATH, entry: { ...formulaNode(f), added: NEXT_RELEASE } })),
  ],
  formulas: INVENTORY_PACK_FORMULAS,
};
