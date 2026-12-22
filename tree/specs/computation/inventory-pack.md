---
aliases: ["Inventory pack"]
tags: [spec, computation]
---
<!-- [[B15]] leanCore, [[C79]] packActivationIsPresentation, [[D96]] emptySlotShowsItsValue, [[C25]] firstClassUnits -->

# Spec: Inventory pack

Serves [[B15]] leanCore. This spec defines when to reorder and how much: the **Inventory Simulator** card and four stock formulas. The formulas give a first answer from averages; the simulator checks that answer against the real history.

- **Files:** The pack is registered in `packs/inventory.ts` (disabled by default, group Analysis) with its functions in `packs/inventoryFormulas.ts`. The card's class is in `nodes/inventory.ts`, its Rust body in `crates/solenoid-core/src/nodes/inventory.rs` ([[node-bodies]]), its React card in `components/InventorySimulatorNode.tsx`, its popup in `components/InventoryRulesPopup.tsx` (opened through `inventoryRulesStore.ts`), and its picture in `components/StockStrip.tsx`. The formulas' bodies are in `fns_packs.rs` `inventory`, and the example is `seedGraphs/packs/pack-inventory.json`.

## Inventory Simulator

The card replays a list of units sold, one number per period, against an ordering rule. A period is a day, a week or a month: Edit Rules says which (`salesPer`), the card's labels, list and Frame name it, and no answer changes with it.

- **A period in order:** deliveries arrive, stock is checked and an order goes out, then demand comes in. An order placed in period `t` with a lead time of `L` arrives before the demand of period `t + L`, so it covers `L` periods of demand, as the textbook reorder point has it. A lead time that ends partway through a period rounds up.
- **When it orders:** on every period that is a multiple of `Check stock every`, when stock on hand plus stock on the way, less what is owed, is at or below the reorder point.
- **How much it orders:** `Same amount every time` orders the fewest whole order quantities that bring that position back above the reorder point. `Fill up to max stock` orders the difference up to `Max stock`.
- **Running out:** with `Customers wait`, demand past the stock is owed and Stock Left goes below 0. With `Customers leave`, the sale is lost and Stock Left stays at 0. Both count it in Ran Short By.
- **Delivery times:** a list is used one per order, in turn, and starts over when it runs out.
- **Starting stock:** empty starts full, at the reorder point plus one order quantity, or at the max.
- **Answers:**
  - `Sales you had stock for` is the share of units handed over in the period they were wanted. It is blank with no demand.
  - `Restocked before running out` is the share of the stretches between deliveries, counting the one still open at the end, in which nothing ran short.
  - `Average stock` averages what is on hand at the end of each period, never below 0.
  - `Total cost, excluding goods` adds the cost per order, the storage cost on each unit in stock at a period's end, and the shortage cost once per unit short. It is blank until a cost is set.
- **Finding the reorder point:** while Reorder point is empty, the card finds the lowest one that meets `How often to be in stock`, counted the way Edit Rules says.
  - A replay's score can dip as the reorder point climbs, so the search starts at the most demand any lead time plus review could hold and comes down, stopping at the first level that misses. It never returns a lower level that passes by luck with a miss above it.
  - Whole-number demand gets a whole-number reorder point.
  - When even the highest reorder point misses, the answer is `#SOLVE!`, naming the best share it reached.
  - The found level fits the history it was given. It is not a forecast.
- **Refusals:** a blank in the sales list is `#VALUE!` naming its position, since a period with no sales is 0. A number below 0, an order size of 0 and a `How often to be in stock` outside 0 to 1 are `#DOMAIN!`. The list holds at most 20,000 periods.

## Units

- Units sold, the order size, the reorder point and the starting stock share one unit, and the Stock day by day Frame, Reorder point and Average stock carry it. A plain number takes that unit.
- Delivery time, Check stock every and How often to be in stock are plain numbers; one with a unit is `#UNIT!`.
- The costs are money, or money per unit sold for the storage and shortage costs, and Total cost carries that money.

## The card and its popup

- The card keeps every number and every answer. The four choices (Each sales number covers, How much to order, When you run out, What counts as being in stock) are in the Edit Rules popup ([[config-popups]]), and the card lists them in plain words.
- With a reorder point given there is nothing to find, so How often to be in stock moves under a `Used only to find a reorder point` caption and the popup says why.
- Costs, and Stock checks and starting stock, are collapsible sections, open once one of their inputs is in use.
- The strip draws stock over time with the reorder point as a dashed line and marks the periods that ran short in red.
- `Sales you had stock for` and `Restocked before running out` show as percents and stay fractions.

## Copy

The reader runs a shop and has never studied inventory or statistics.

- **Every label stands alone.** A label, choice, column, variable or list line has to say what it means with nothing around it: `Units sold per day` over "Demand", `Check stock every (days)` over "Review period", `Yearly Storage Cost per Unit` over "Holding cost". Times name their day, week or month, never "period".
- **A sentence that names something on the card puts it in quotes,** as it reads there: Leave "Reorder point" blank.
- The wording is how the card would be explained out loud: `Customers wait` over "backordered", `Fill up to max stock` over "order-up-to level". The trade's names (lead time, fill rate, service level, EOQ, newsvendor) appear once, in help or a formula card's name, so someone who knows them can find them.
- The popup's choices come in matching pairs (`Customers wait`, `Customers leave`), and the card's list repeats them in the same words.

## The example

Rosa runs a bike shop and does its ordering. Each group is one of Rosa's questions with its answer on the last card: what to order today, whether the formula's reorder point holds up against last year's sales, and how many winter gloves to buy. The recipe is in `scripts/gen-pack-seeds.test.ts`; `node scripts/tune-seeds.mjs packs/pack-inventory` lays it out afterwards.

## The formulas

Each is a function and a preset card, and answers item by item, so one computed column covers a table of items.

- `SAFETYSTOCK(average_units_sold, units_sold_stdev, delivery_time, in_stock_rate, [delivery_stdev])` is `z × √(delivery_time × units_sold_stdev² + average_units_sold² × delivery_stdev²)`, with `z = NORM.S.INV(in_stock_rate)`.
- `REORDERPOINT(…)` takes the same arguments and adds `average_units_sold × delivery_time`.
- `ORDERQUANTITY(units_sold, order_cost, storage_cost)` is `√(2 × units_sold × order_cost ÷ storage_cost)`, the textbook EOQ.
- `ONETIMEORDER(expected_units_sold, units_sold_stdev, price, cost, [leftover_value])` is `NORM.INV` of `(price − cost) ÷ (price − leftover_value)`, never below 0: the textbook newsvendor.
- **What the in-stock rate means:** the chance of not running out before an order arrives, which is the simulator's `Restocked before running out`, not its `Sales you had stock for`.
- **Checking once a period:** the formula assumes stock is watched all the time. Checked once a period, stock is already past the level when the order goes out, so the real share comes in lower. Adding half a period to the delivery time makes up most of it for a steady item; the help says so and the example does it.
- **Units:** a safety stock, reorder point or one-time order comes back in the units sold's unit; ORDERQUANTITY's follows from its arithmetic. A delivery time with a unit is `#UNIT!`.
- **Refusals:** an in-stock rate outside 0 to 1 (exclusive), a negative spread, or a cost outside the leftover value to the price is `#DOMAIN!`.
