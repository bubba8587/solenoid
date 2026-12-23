---
aliases: ["Inventory pack"]
tags: [spec, computation]
---
<!-- [[B15]] leanCore, [[B11]] maximalMerge, [[C17]] shareImpl, [[C79]] packActivationIsPresentation, [[D96]] emptySlotShowsItsValue, [[C25]] firstClassUnits -->

# Spec: Inventory pack

Serves [[B15]] leanCore. This spec defines when to reorder and how much: the **Reorder Point**, **Order Quantity (EOQ)** and **One-Time Order (Newsvendor)** nodes, the four functions they run, and the **Inventory Simulator** node. The first three give an answer from averages, and Inventory Simulator checks that answer against a real sales history.

- **Files:** The pack is registered in `packs/inventory.ts` (disabled by default, group Analysis) and declares its functions in `packs/inventoryFormulas.ts`. The node classes are in `nodes/inventory.ts` and their Rust bodies in `crates/solenoid-core/src/nodes/inventory.rs` ([[node-bodies]]). The functions' bodies are in `fns_packs.rs` `inventory`. Inventory Simulator draws its card in `components/InventorySimulatorNode.tsx`, its popup in `components/InventoryRulesPopup.tsx` (opened through `inventoryRulesStore.ts`) and its picture in `components/StockStrip.tsx`; the other three cards are in `components/InventoryNodes.tsx`. The example is `seedGraphs/packs/pack-inventory.json`.

## The stock nodes and their functions

Each stock node runs its function in the Rust core (`function_value` in `nodes/formula.rs`), so a card and a formula give one answer, with the same units and the same errors. None of the three is a formula card. Each one answers item by item, so a column of products wired in answers a column.

| Node | Functions | Answer |
|---|---|---|
| Reorder Point | `REORDERPOINT`, `SAFETYSTOCK` | `Safety stock` is `z × √(lead_time × demand_stdev² + average_demand² × lead_time_stdev²)`, with `z = NORM.S.INV(in_stock_rate)`. `Reorder point` adds `average_demand × lead_time` to it. |
| Order Quantity (EOQ) | `ORDERQUANTITY` | `√(2 × demand × order_cost ÷ storage_cost)` |
| One-Time Order (Newsvendor) | `ONETIMEORDER` | `expected_demand + NORM.S.INV((price − cost) ÷ (price − leftover_value)) × demand_stdev`, never below 0 |

- **Reorder Point is one node with two outputs:** the two functions take the same five arguments, and a safety stock is part of its reorder point ([[B11]] maximalMerge).
- **Settings:** `Target in-stock rate` falls back to 0.95, and `Lead time standard deviation` and `Leftover value` to 0, on the card and in the function's empty slot alike ([[input-roles]]). With any other input empty, the answer is blank.
- **What the in-stock rate means:** the chance that a delivery arrives before the stock runs out, which is Inventory Simulator's `On-time restocks`, not its `Demand met`.
- **Checking once a day:** the formula assumes stock is watched all the time. When stock is checked once a day, it is already below the reorder point by the time an order goes out, so fewer deliveries arrive in time than the target asks. Adding half a day to the lead time makes up most of the gap for a steady item. The `Lead time (days)` tooltip says so and the example does it.
- **Units:** a safety stock, reorder point or one-time order carries the demand's unit, and an order quantity carries the unit its arithmetic gives. The Reorder Point node reads a lead time with a time unit in days, as its label says. A function doesn't say which period its numbers cover, so a lead time with a unit is `#UNIT!` there.
- **Refusals:** an in-stock rate outside 0 to 1 (exclusive), a number below 0, or a cost outside the leftover value to the price is `#DOMAIN!`. A storage cost of 0 is `#DIV/0!`.

## Inventory Simulator

The Inventory Simulator node replays a demand list, one number per sales period, against an ordering rule. A sales period is a day, a week or a month, set in Edit Rules (`salesPer`). The card's labels, its rules list and its Frame name the period.

- **A period in order:** deliveries arrive, stock is checked and an order goes out, then demand comes in. An order placed in period `t` with a lead time of `L` arrives before the demand of period `t + L`, so it covers `L` periods of demand, as the textbook reorder point has it. A lead time that ends partway through a period rounds up.
- **When it orders:** on every period that is a multiple of the X in `Check stock every [X] days`, when stock on hand plus stock on the way, less what is owed, is at or below the reorder point.
- **How much it orders:** `Fixed quantity` orders the fewest whole order quantities that bring that position back above the reorder point. `Refill to max stock` orders the difference up to `Max stock`.
- **Running out:** with `Late sale`, demand past the stock is owed and `Stock Left` goes below 0. With `Lost sale`, the sale is lost and `Stock Left` stays at 0. Both count it in `Shortage`.
- **Lead times:** a list is used one per order, in turn, and starts over when it runs out.
- **Starting stock:** left empty, the replay starts full, at the reorder point plus one order quantity, or at the max.
- **Answers:**
  - `Demand met` is the share of units handed over in the period they were wanted. It is blank with no demand.
  - `On-time restocks` is the share of the stretches between deliveries, counting the one still open at the end, in which nothing ran short.
  - `Average stock` averages what is on hand at the end of each period, never below 0.
  - `Total cost, excluding goods` adds the cost per order, the storage cost on each unit in stock at a period's end, and the shortage cost once per unit short. It is blank until a cost is set.
- **Finding the reorder point:** while `Reorder point` is empty, Inventory Simulator finds the lowest one that meets `Target in-stock rate`, measured the way Edit Rules says.
  - A replay's score can dip as the reorder point climbs, so the search starts at the most demand any lead time plus stock check could hold and comes down, stopping at the first level that misses. It never returns a lower level that passes by luck with a miss above it.
  - Whole-number demand gets a whole-number reorder point.
  - When even the highest reorder point misses, the answer is `#SOLVE!`, naming the best share it reached.
  - The found level fits the history it was given. It is not a forecast.
- **Refusals:** a blank in the demand list is `#VALUE!` naming its position, since a period with no sales is 0. A number below 0, an order size of 0 and a `Target in-stock rate` outside 0 to 1 are `#DOMAIN!`. The list holds at most 20,000 periods.

### Units

- Demand, the order size, the reorder point and the starting stock share one unit, and the stock Frame, `Reorder point` and `Average stock` carry it. A plain number takes that unit.
- A lead time or a stock check interval with a time unit converts to the sales period, a month being a twelfth of 365.25 days. A plain number already counts periods. Any other unit is `#UNIT!`.
- `Target in-stock rate` is a plain number; one with a unit is `#UNIT!`.
- The costs are money, or money per unit of demand for the storage and shortage costs, and `Total cost, excluding goods` carries that money.

### The card and its popup

- The card keeps every number and every answer. The four choices (`Sales period length`, `Order size`, `Out-of-stock outcome`, `In-stock rate measure`) are in the Edit Rules popup ([[config-popups]]), and the card lists the ones in force under the same names. The numbers aren't repeated in the list.
- With a reorder point given there is nothing to find, so `Target in-stock rate` moves under a `Reorder point search only` caption, the measure leaves the list, and the popup says why.
- Costs, and Stock checks and starting stock, are collapsible sections, open once one of their inputs is in use. A collapsed card draws every input behind one pill.
- The strip draws stock over time with the reorder point as a dashed line and marks the periods that ran short in red.
- `Demand met` and `On-time restocks` show as percents and stay fractions.

## Labels

The labels are for someone who runs a shop and has never studied inventory or statistics; `DESIGN.md` § 7 has the wording rules. Times name their day, week or month, never "period". Trade words stay: demand, lead time, reorder point, safety stock, shortage cost. The textbook names (fill rate, service level, EOQ, newsvendor) appear once each, in help or in a node's name, so someone who knows them can find the node.

## The example

Rosa runs a bike shop and does its ordering. Every node in the pack is on the canvas, with its numbers in its fields or wired in from ordinary cards. No Expression or Computed Column stands in for one (`packSeeds.test.ts` checks every pack's example).

- Each group is one question, its note asks it, and its last card answers it: the reorder point for helmets, how many to order at a time, whether that reorder point holds up against last year's sales, whether to order today, and how many winter gloves to buy.
- Helmets sell in bursts, so Reorder Point's answer (35) restocks on time 81% of the time where 95% was asked, and Inventory Simulator finds 42. Today's stock of 38 sits between the two, so the simulation changes the answer.

The recipe is in `scripts/gen-pack-seeds.test.ts`, with every card placed by hand there.
