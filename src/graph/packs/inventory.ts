// [[B15]] leanCore, [[C79]] packActivationIsPresentation; tree/specs/computation/inventory-pack.md
import { InventorySimulatorNode, OneTimeOrderNode, OrderQuantityNode, ReorderPlannerNode, ReorderPointNode } from "../nodeClasses";
import { NEXT_RELEASE } from "../release";
import type { Pack } from "./packShared";
import { INVENTORY_PACK_FORMULAS } from "./inventoryFormulas";

// Catalog type strings must not change: saves and formula names key on them.
const PATH = ["Packs", "Inventory"];

export const INVENTORY_PACK: Pack = {
  id: "inventory",
  seed: "pack-inventory",
  name: "Inventory",
  description: "What to order today, and how much. \"Reorder Planner\" reads your products and your sales and builds the whole order list, and \"Inventory Simulator\" plays past sales back to test it.",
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
      type: "inv-reorder-planner", added: NEXT_RELEASE, label: "Reorder Planner",
      description: "Works out what to order today for every product you sell: which ones, how many, and what it'll cost. Give it your products and your sales, and it learns from each product's own sales how low you can safely let it get.",
      create: () => new ReorderPlannerNode(),
      keywords: "purchase order buying list replenishment restock reorder what to order today inventory stock stockout run out supplier sku min max shop store warehouse",
    } },
    { path: PATH, entry: {
      type: "inv-reorder-point", added: NEXT_RELEASE, label: "Reorder Point",
      fx: ["REORDERPOINT", "SAFETYSTOCK"],
      description: "Calculates when to order more: the stock you'll sell while you wait for a delivery, plus some extra to be safe. \"Normal\" assumes highs and lows are equally likely (a bell curve), and \"Gamma\" leaves room for a few very big days. Neither one knows about busy seasons. \"Inventory Simulator\" tests the answer on your real sales.",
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
