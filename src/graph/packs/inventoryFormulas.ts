// [[C17]] shareImpl, [[C51]] formulaNaming

import type { PackFormula } from "./packShared";

export const INVENTORY_PACK_FORMULAS: PackFormula[] = [
  { name: "SAFETYSTOCK", arity: [4, 5], signature: "average_units_sold, units_sold_stdev, delivery_time, in_stock_rate, [delivery_stdev (0)]" },
  { name: "REORDERPOINT", arity: [4, 5], signature: "average_units_sold, units_sold_stdev, delivery_time, in_stock_rate, [delivery_stdev (0)]" },
  { name: "ORDERQUANTITY", arity: [3, 3], signature: "units_sold, order_cost, storage_cost" },
  { name: "ONETIMEORDER", arity: [4, 5], signature: "expected_units_sold, units_sold_stdev, price, cost, [leftover_value (0)]" },
];
