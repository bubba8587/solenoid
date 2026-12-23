// [[B15]] leanCore, [[C79]] packActivationIsPresentation; tree/specs/computation/inventory-pack.md
import { InventorySimulatorNode, OneTimeOrderNode, OrderQuantityNode, ReorderPointNode } from "../nodeClasses";
import { NEXT_RELEASE } from "../release";
import type { Pack } from "./packShared";
import { INVENTORY_PACK_FORMULAS } from "./inventoryFormulas";

// Catalog type strings must not change: saves and formula names key on them.
const PATH = ["Packs", "Inventory"];

export const INVENTORY_PACK: Pack = {
  id: "inventory",
  seed: "pack-inventory",
  name: "Inventory",
  description: "When to order more stock, and how much. Three cards work out the numbers, and \"Inventory Simulator\" tries your reorder point and order quantity on past sales.",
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
    { path: PATH, entry: {
      type: "inv-reorder-point", added: NEXT_RELEASE, label: "Reorder Point",
      fx: ["REORDERPOINT", "SAFETYSTOCK"],
      description: "Calculates when to order more: the stock you'll sell while you wait for a delivery, plus some extra to be safe. Assumes demand is usually close to the average, with highs and lows equally likely (a bell curve). \"Inventory Simulator\" tests the answer on your real sales.",
      create: () => new ReorderPointNode(),
      keywords: "safety stock buffer cushion spare rop when to order replenish min level trigger lead time variability service level",
    } },
    { path: PATH, entry: {
      type: "inv-order-quantity", added: NEXT_RELEASE, label: "Order Quantity (EOQ)",
      fx: ["ORDERQUANTITY"],
      description: "Calculates the cheapest number to order at a time. Big orders cost more to store, and small ones mean paying for shipping more often.",
      create: () => new OrderQuantityNode(),
      keywords: "best economic order quantity eoq wilson lot size batch how much to order",
    } },
    { path: PATH, entry: {
      type: "inv-one-time-order", added: NEXT_RELEASE, label: "One-Time Order (Newsvendor)",
      fx: ["ONETIMEORDER"],
      description: "Calculates how many to buy when you only get one chance to order, like holiday or seasonal stock.",
      create: () => new OneTimeOrderNode(),
      keywords: "newsvendor newsboy single period seasonal perishable fashion one time buy salvage",
    } },
  ],
  formulas: INVENTORY_PACK_FORMULAS,
};
