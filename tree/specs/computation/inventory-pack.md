---
aliases: ["Inventory pack"]
tags: [spec, computation]
---
<!-- [[B15]] leanCore, [[C79]] packActivationIsPresentation, [[D96]] emptySlotShowsItsValue, [[C25]] firstClassUnits -->

# Spec: Inventory pack

Serves [[B15]] leanCore. This spec defines when to reorder and how much: the **Inventory Simulator** card and four stock formulas. The formulas give a first answer from averages; the simulator checks that answer against the real history.

- **Files:** The pack is registered in `packs/inventory.ts` (disabled by default, group Analysis) with its functions in `packs/inventoryFormulas.ts`. The card's class is in `nodes/inventory.ts`, its Rust body in `crates/solenoid-core/src/nodes/inventory.rs` ([[node-bodies]]), its React card in `components/InventorySimulatorNode.tsx`, its popup in `components/InventoryRulesPopup.tsx` (opened through `inventoryRulesStore.ts`), and its picture in `components/StockStrip.tsx`. The formulas' bodies are in `fns_packs.rs` `inventory`, and the example is `seedGraphs/packs/pack-inventory.json`.

## Inventory Simulator

The card replays a demand list, one number per period, against an ordering rule. A period is a day, a week or a month: Edit Rules says which (`salesPer`), the card's labels, list and Frame name it, and no answer changes with it.

- **A period in order:** deliveries arrive, stock is checked and an order goes out, then demand comes in. An order placed in period `t` with a lead time of `L` arrives before the demand of period `t + L`, so it covers `L` periods of demand, as the textbook reorder point has it. A lead time that ends partway through a period rounds up.
- **When it orders:** on every period that is a multiple of the X in `Check stock every [X] days`, when stock on hand plus stock on the way, less what is owed, is at or below the reorder point.
- **How much it orders:** `Fixed quantity` orders the fewest whole order quantities that bring that position back above the reorder point. `Refill to max stock` orders the difference up to `Max stock`.
- **Running out:** with `Late sale`, demand past the stock is owed and Stock Left goes below 0. With `Lost sale`, the sale is lost and Stock Left stays at 0. Both count it in Shortage.
- **Lead times:** a list is used one per order, in turn, and starts over when it runs out.
- **Starting stock:** empty starts full, at the reorder point plus one order quantity, or at the max.
- **Answers:**
  - `Demand met` is the share of units handed over in the period they were wanted. It is blank with no demand.
  - `On-time restocks` is the share of the stretches between deliveries, counting the one still open at the end, in which nothing ran short.
  - `Average stock` averages what is on hand at the end of each period, never below 0.
  - `Total cost, excluding goods` adds the cost per order, the storage cost on each unit in stock at a period's end, and the shortage cost once per unit short. It is blank until a cost is set.
- **Finding the reorder point:** while Reorder point is empty, the card finds the lowest one that meets `Target in-stock rate`, counted the way Edit Rules says.
  - A replay's score can dip as the reorder point climbs, so the search starts at the most demand any lead time plus review could hold and comes down, stopping at the first level that misses. It never returns a lower level that passes by luck with a miss above it.
  - Whole-number demand gets a whole-number reorder point.
  - When even the highest reorder point misses, the answer is `#SOLVE!`, naming the best share it reached.
  - The found level fits the history it was given. It is not a forecast.
- **Refusals:** a blank in the demand list is `#VALUE!` naming its position, since a period with no sales is 0. A number below 0, an order size of 0 and a `Target in-stock rate` outside 0 to 1 are `#DOMAIN!`. The list holds at most 20,000 periods.

## Units

- Demand, the order size, the reorder point and the starting stock share one unit, and the Daily stock Frame, Reorder point and Average stock carry it. A plain number takes that unit.
- Lead time, the stock check interval and Target in-stock rate are plain numbers; one with a unit is `#UNIT!`.
- The costs are money, or money per unit of demand for the storage and shortage costs, and Total cost carries that money.

## The card and its popup

- The card keeps every number and every answer. The four choices (Sales period length, Order size, Out-of-stock outcome, In-stock rate measure) are in the Edit Rules popup ([[config-popups]]), and the card lists them in plain words.
- With a reorder point given there is nothing to find, so Target in-stock rate moves under a `Reorder point search only` caption and the popup says why.
- Costs, and Stock checks and starting stock, are collapsible sections, open once one of their inputs is in use.
- The strip draws stock over time with the reorder point as a dashed line and marks the periods that ran short in red.
- `Demand met` and `On-time restocks` show as percents and stay fractions.

## Copy

The reader runs a shop and has never studied inventory or statistics.

- **Every label stands alone.** A label, choice, column, variable or list line has to say what it means with nothing around it: `Daily demand` over "Demand", `Lead time (days)` over "Lead time", `Check stock every [X] days` over "Review period". Times name their day, week or month, never "period".
- **A label is a noun, and so is a choice, a column and an example card's title:** `Sales period length`, `Order size`, `Out-of-stock outcome`, never a clause left open ("Each sales number covers") or a question ("What counts as being in stock"). `Check stock every [X] days` is the one exception, with its number written as [X].
- **A sentence that names something on the card puts it in quotes,** as it reads there: Leave "Reorder point" blank.
- The wording is how the card would be explained out loud: `Late sale` over "backordered", `Refill to max stock` over "order-up-to level". The trade words a shop already uses stay: demand, lead time, reorder point, shortage cost. The textbook's names (fill rate, service level, EOQ, newsvendor) appear once, in help or a formula card's name, so someone who knows them can find them.
- The popup's choices come in matching pairs (`Late sale`, `Lost sale`), and the card's list repeats them in the same words.

## The example

Rosa runs a bike shop and does its ordering. Every formula in the pack is there as its own card, under the name the Add menu gives it, with its numbers in its fields or wired in from ordinary cards. No Expression or Computed Column stands in for one (`packSeeds.test.ts` checks every pack's example).

- Each group is one question, its note asks it, and its last card answers it: the reorder point for helmets, how many to order at a time, whether that reorder point holds up against last year's sales, whether to order today, and how many winter gloves to buy.
- Helmets sell in bursts, so the formula's reorder point (35) restocks on time 81% of the time where 95% was asked, and the simulator finds 42. Today's stock of 38 sits between the two, so the simulator changes the answer.

The recipe is in `scripts/gen-pack-seeds.test.ts`, with every card placed by hand there.

## The formulas

Each is a function and a preset card, and answers item by item, so one computed column covers a table of items.

- `SAFETYSTOCK(average_demand, demand_stdev, lead_time, in_stock_rate, [lead_time_stdev])` is `z × √(lead_time × units_sold_stdev² + average_units_sold² × delivery_stdev²)`, with `z = NORM.S.INV(in_stock_rate)`.
- `REORDERPOINT(…)` takes the same arguments and adds `average_demand × lead_time`.
- `ORDERQUANTITY(demand, order_cost, storage_cost)` is `√(2 × demand × order_cost ÷ storage_cost)`, the textbook EOQ.
- `ONETIMEORDER(expected_demand, demand_stdev, price, cost, [leftover_value])` is `NORM.INV` of `(price − cost) ÷ (price − leftover_value)`, never below 0: the textbook newsvendor.
- **What the in-stock rate means:** the chance of not running out before an order arrives, which is the simulator's `On-time restocks`, not its `Demand met`.
- **Checking once a period:** the formula assumes stock is watched all the time. Checked once a period, stock is already past the level when the order goes out, so the real share comes in lower. Adding half a period to the lead time makes up most of it for a steady item; the help says so and the example does it.
- **Units:** a safety stock, reorder point or one-time order comes back in demand's unit; ORDERQUANTITY's follows from its arithmetic. A lead time with a unit is `#UNIT!`.
- **Refusals:** an in-stock rate outside 0 to 1 (exclusive), a negative spread, or a cost outside the leftover value to the price is `#DOMAIN!`.
