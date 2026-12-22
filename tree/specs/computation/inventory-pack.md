---
aliases: ["Inventory pack"]
tags: [spec, computation]
---
<!-- [[B15]] leanCore, [[C79]] packActivationIsPresentation, [[D96]] emptySlotShowsItsValue, [[C25]] firstClassUnits -->

# Spec: Inventory pack

Serves [[B15]] leanCore. This spec defines when to reorder and how much: the **Inventory Simulator** card and four stock formulas. The formulas give a first answer from averages; the simulator checks that answer against the real history.

- **Files:** The pack is registered in `packs/inventory.ts` (disabled by default, group Analysis) with its functions in `packs/inventoryFormulas.ts`. The card's class is in `nodes/inventory.ts`, its Rust body in `crates/solenoid-core/src/nodes/inventory.rs` ([[node-bodies]]), its React card in `components/InventorySimulatorNode.tsx`, its popup in `components/InventoryRulesPopup.tsx` (opened through `inventoryRulesStore.ts`), and its picture in `components/StockStrip.tsx`. The formulas' bodies are in `fns_packs.rs` `inventory`, and the example is `seedGraphs/packs/pack-inventory.json`.

## Inventory Simulator

The card replays a demand list, one item per period, against an ordering rule.

- **A period in order:** deliveries arrive, stock is checked and an order goes out, then demand comes in. An order placed in period `t` with a lead time of `L` arrives before the demand of period `t + L`, so it covers `L` periods of demand, as the textbook reorder point has it. A lead time that ends partway through a period rounds up.
- **When it orders:** on every period that is a multiple of `Time between checks`, when stock on hand plus stock on the way, less what is owed, is at or below the reorder point.
- **How much it orders:** `Same every time` orders the fewest whole order quantities that bring that position back above the reorder point. `Top up to a max` orders the difference up to `Max stock`.
- **Running out:** with `Customers wait`, demand past the stock is owed and Stock goes below 0. With `Customers leave`, the sale is lost and Stock stays at 0. Both count it as Short.
- **Lead times:** a list is used one per order, in turn, and starts over when it runs out.
- **Starting stock:** empty starts full, at the reorder point plus one order quantity, or at the max.
- **Answers:**
  - `Demand met` is the share of units handed over in the period they were wanted. It is blank with no demand.
  - `Restocked in time` is the share of the stretches between deliveries, counting the one still open at the end, in which nothing ran short.
  - `Average stock` averages what is on hand at the end of each period, never below 0.
  - `Total cost` adds the cost per order, the holding cost on each unit in stock at a period's end, and the shortage cost once per unit short. It is blank until a cost is set.
- **Finding the reorder point:** while Reorder point is empty, the card finds the lowest one that meets `Target`, counted the way Edit Rules says.
  - A replay's score can dip as the reorder point climbs, so the search starts at the most demand any lead time plus review could hold and comes down, stopping at the first level that misses. It never returns a lower level that passes by luck with a miss above it.
  - Whole-number demand gets a whole-number reorder point.
  - When even the highest reorder point misses, the answer is `#SOLVE!`, naming the best share it reached.
  - The found level fits the history it was given. It is not a forecast.
- **Refusals:** a blank in Demand is `#VALUE!` naming the item, since a period with no sales is 0. Demand below 0, an order size of 0 and a Target outside 0 to 1 are `#DOMAIN!`. Demand holds at most 20,000 periods.

## Units

- Demand, the order size, the reorder point and the starting stock share one unit, and the Stock over time Frame, Reorder point and Average stock carry it. A plain number takes that unit.
- Lead time, Time between checks and Target are plain numbers; one with a unit is `#UNIT!`.
- The costs are money, or money per unit of demand for the holding and shortage costs, and Total cost carries that money.

## The card and its popup

- The card keeps every number and every answer. The three choices (How much to order, When you run out, What to aim for) are in the Edit Rules popup ([[config-popups]]), and the card lists them in plain words.
- With a reorder point given there is nothing to find, so Target moves under an `Only for finding a reorder point` caption and the popup says why.
- Costs and Timing are collapsible sections, open once one of their inputs is in use.
- The strip draws stock over time with the reorder point as a dashed line and marks the periods that ran short in red.
- `Demand met` and `Restocked in time` show as percents and stay fractions.

## Copy

- The wording is how the card would be explained out loud (author 2026-12-22): `Customers wait` over "backordered", `Top up to a max` over "order-up-to level", `Restocked in time` over "cycle service level". The trade's own names (fill rate, service level) appear once, in the outputs' tooltips, so someone who knows them can find them.
- The popup asks questions and the choices answer them, in matching pairs (`Customers wait`, `Customers leave`). The card's list says the same things as instructions: Order, Check stock, When you run out, Aim for.
- Labels shared with the formulas keep the names a stockroom already uses: Lead time, Reorder point, Order cost, Holding cost.

## The formulas

Each is a function and a preset card, and answers item by item, so one computed column covers a table of items.

- `SAFETYSTOCK(demand, demand_sd, lead_time, service_level, [lead_time_sd])` is `z × √(lead_time × demand_sd² + demand² × lead_time_sd²)`, with `z = NORM.S.INV(service_level)`.
- `REORDERPOINT(…)` takes the same arguments and adds `demand × lead_time`.
- `EOQ(demand, order_cost, holding_cost)` is `√(2 × demand × order_cost ÷ holding_cost)`.
- `NEWSVENDOR(demand, demand_sd, price, cost, [salvage])` is `NORM.INV` of `(price − cost) ÷ (price − salvage)`, never below 0.
- **What the service level means:** the chance of not running out before an order arrives, which is the simulator's `Restocked in time`, not its `Demand met`.
- **Checking once a period:** the formula assumes stock is watched all the time. Checked once a period, stock is already past the level when the order goes out, so the real share comes in lower. Adding half a period to the lead time makes up most of it for a steady item, and the lead time help says so.
- **Units:** a safety stock, reorder point or one-time order comes back in demand's unit; EOQ's follows from its arithmetic. A lead time with a unit is `#UNIT!`.
- **Refusals:** a service level outside 0 to 1 (exclusive), a negative spread, or a cost outside salvage to price is `#DOMAIN!`.
