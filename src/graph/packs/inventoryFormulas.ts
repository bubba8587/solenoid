// [[C17]] shareImpl, [[C51]] formulaNaming

import type { PackFormula } from "./packShared";

export const INVENTORY_PACK_FORMULAS: PackFormula[] = [
  { name: "SAFETYSTOCK", arity: [4, 5], signature: "demand, demand_sd, lead_time, service_level, [lead_time_sd (0)]" },
  { name: "REORDERPOINT", arity: [4, 5], signature: "demand, demand_sd, lead_time, service_level, [lead_time_sd (0)]" },
  { name: "EOQ", arity: [3, 3], signature: "demand, order_cost, holding_cost" },
  { name: "NEWSVENDOR", arity: [4, 5], signature: "demand, demand_sd, price, cost, [salvage (0)]" },
];
