// [[C17]] shareImpl, [[C51]] formulaNaming

import type { PackFormula } from "./packShared";

export const INVENTORY_PACK_FORMULAS: PackFormula[] = [
  { name: "SAFETYSTOCK", arity: [4, 6], signature: "average_demand, demand_stdev, lead_time, in_stock_rate, [lead_time_stdev (0)], [demand_distribution (normal)]" },
  { name: "REORDERPOINT", arity: [4, 6], signature: "average_demand, demand_stdev, lead_time, in_stock_rate, [lead_time_stdev (0)], [demand_distribution (normal)]" },
  { name: "ORDERQUANTITY", arity: [3, 3], signature: "demand, order_cost, storage_cost" },
  { name: "ONETIMEORDER", arity: [4, 5], signature: "expected_demand, demand_stdev, price, cost, [leftover_value (0)]" },
];
