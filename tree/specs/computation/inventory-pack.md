---
aliases: ["Inventory pack"]
tags: [spec, computation]
---
<!-- [[B15]] leanCore, [[B11]] maximalMerge, [[C17]] shareImpl, [[C79]] packActivationIsPresentation, [[D96]] emptySlotShowsItsValue, [[C25]] firstClassUnits -->

# Spec: Inventory pack

Serves [[B15]] leanCore. This spec defines when to reorder and how much. The **Reorder Planner** node answers for every product a business sells at once, from its products table and its sales export. The **Reorder Point**, **Order Quantity (EOQ)** and **One-Time Order (Newsvendor)** nodes, with the four functions they run, answer for one product from averages, and the **Inventory Simulator** node checks an answer against a real sales history.

- **Files:** The pack is registered in `packs/inventory.ts` (disabled by default, group Analysis) and declares its functions in `packs/inventoryFormulas.ts`. The node classes are in `nodes/inventory.ts` and their Rust bodies in `crates/solenoid-core/src/nodes/inventory.rs` and `reorder.rs` ([[node-bodies]]). The functions' bodies are in `fns_packs.rs` `inventory`. Inventory Simulator draws its card in `components/InventorySimulatorNode.tsx`, its popup in `components/InventoryRulesPopup.tsx` (opened through `inventoryRulesStore.ts`) and its picture in `components/StockStrip.tsx`; Reorder Planner draws in `components/ReorderPlannerNode.tsx` and `components/CoverageBars.tsx`, and the other three cards are in `components/InventoryNodes.tsx`. The example is `seedGraphs/packs/pack-inventory.json`.

## Reorder Planner

The Reorder Planner node takes a products table, one row per product, and a sales table, one row per sale, and answers the order list: what to order today, how many, what it costs, and when each other product is next due.

- **Columns:** every column it reads is named in a field ([[node-classes]] § Reading inputs, No column name is reserved), picked in the columns popup ([[config-popups]] § The columns popup). `Product`, `In stock`, `Lead time (days)` and the three sales columns fall back to a common name shown in the field. `On the way`, `Unit cost` and `Case size` are off until named. A name the table doesn't have is `#REF!` naming the field.
- **Reorder point:** the lowest level that covered demand in the target share of every run of `lead time + 1` days in a row in the product's own daily sales (`covering`). The extra day is the one that passes before a daily count shows the stock has dropped. It reads the sales as they were, so bulk buyers and quiet weeks count, where `REORDERPOINT` assumes a bell curve.
  - *Why not Inventory Simulator's search:* a replay sees about one lead time per order, so a year of monthly orders gives it twelve to judge by, and its answer moves with the order size. The runs of days give it about 365.
  - Learned from one year and replayed over 3,000 later days of steady, mixed, bulk and slow sales at 3, 10 and 21 days' wait, the points restocked on time 91% to 99.8% of the time for a target of 95%, where `REORDERPOINT` with the same lead time gave 55% to 98.9%. `reorderPlanner.test.ts` keeps a smaller version of that check.
- **A product's history** runs from its first sale to the stock count date, days without a sale counting as 0, so a new product isn't averaged over months it didn't exist. `Sales history (days)` shortens it. A return (a negative quantity) takes its units off that day.
- **Ordering:** a product is due when stock on hand plus stock on the way is at or below its reorder point. The order brings it back to the reorder point plus `Order coverage (days)` of average demand, rounded up to full cases, or to whole units where the stock and sales are whole.
- **Status**, which also orders the list, the most pressing first:
  - `Urgent order`: due, and the stock lasts fewer days than a delivery takes.
  - `Order today`: due.
  - `Enough stock`: `Order Date` is the day its average demand brings it down to the reorder point.
  - `Short sales history`: fewer days of sales than one wait, so no reorder point is given.
  - `Missing stock count` and `Missing lead time`: the cell is blank. Only that product goes without an answer.
  - `No sales`: nothing sold in its history, or as much returned as sold.
- **The order list** keeps the products' own columns, such as a supplier to group by, and adds `Status`, `Daily Demand`, `Days Left`, `Run-Out Date`, `Reorder Point`, `Order Date`, `Order Quantity` and `Order Cost`, replacing a column of the same name. `Days Left` counts stock on the way.
- **The stock count date** is the last sale's day while empty, so a saved graph answers the same tomorrow. Later sales are left out.
- **Refusals:** a product listed twice is `#VALUE!`, since both rows would claim the same sales. So is a cell that isn't a number or a date, naming the column and the product. A number below 0 in `On the way`, `Case size` or `Lead time (days)` is `#DOMAIN!`. Stock below 0 is units owed. Products in the sales but not in the products table are left off the list and counted on the card as `Unlisted products sold`.
- **Units:** stock, sales, stock on the way and case size share one unit, which the list carries. A lead time column with a time unit converts to days, and so do the two day settings. A unit cost is money, or money per unit of stock.
- **The picture:** a bar of days left for each of the ten most pressing products, with a tick at the lead time, red where the stock runs out before the tick and in the accent where an order is due. The bar is full at twice the longest lead time shown.

## The stock nodes and their functions

Each stock node runs its function in the Rust core (`function_value` in `nodes/formula.rs`), so a card and a formula give one answer, with the same units and the same errors. None of the three is a formula card. Each one answers item by item, so a column of products wired in answers a column.

| Node | Functions | Answer |
|---|---|---|
| Reorder Point | `REORDERPOINT`, `SAFETYSTOCK` | `Safety stock` is `z × √(lead_time × demand_stdev² + average_demand² × lead_time_stdev²)`, with `z = NORM.S.INV(in_stock_rate)`. `Reorder point` adds `average_demand × lead_time` to it. |
| Order Quantity (EOQ) | `ORDERQUANTITY` | `√(2 × demand × order_cost ÷ storage_cost)` |
| One-Time Order (Newsvendor) | `ONETIMEORDER` | `expected_demand + NORM.S.INV((price − cost) ÷ (price − leftover_value)) × demand_stdev`, never below 0 |

- **Reorder Point is one node with two outputs:** the two functions take the same six arguments, and a safety stock is part of its reorder point ([[B11]] maximalMerge).
- **Demand distribution:** the Reorder Point node's setting, and the sixth argument of `REORDERPOINT` and `SAFETYSTOCK`, says what shape demand over the lead time has. `Normal`, the default, is the table's formula. `Gamma` reads the reorder point off the gamma distribution with the same average and standard deviation, which never goes below 0 and has a longer upper tail, and the safety stock is what that leaves above the average. Any other name is `#VALUE!`.
  - *Why gamma:* on twelve made-up sales patterns at 3, 10 and 30 days' wait, leaving out seasons and streaks, gamma was never more than a point short of a 95% or 99% target, and Normal was in 11 of 60 cases. Its cost is stock: 9% more than needed at 99%, on average.
  - *Why not Poisson or negative binomial:* Poisson ignores the standard deviation, and fell short in 38 of the same 60 cases. Negative binomial has no answer where the variance is at or below the average, and changes its answer with the unit demand is counted in; where it answers, it nearly always lands within a unit of gamma.
  - *Seasons and streaks:* both distributions treat each day as unrelated to the one before, so both fall well short of the target on demand that rises and falls over the year.
- **Settings:** `Target in-stock rate` falls back to 0.95, and `Lead time standard deviation` and `Leftover value` to 0, on the card and in the function's empty slot alike ([[input-roles]]). With any other input empty, the answer is blank.
- **What the in-stock rate means:** the chance that a delivery arrives before the stock runs out, which is Inventory Simulator's `On-time restocks`, not its `Demand met`.
- **Checking once a day:** the formula assumes stock is watched all the time. When stock is checked once a day, it is already below the reorder point by the time an order goes out, so fewer deliveries arrive in time than the target asks. Adding half a day to the lead time makes up most of the gap for a steady item. The `Lead time (days)` tooltip says so.
- **Units:** a safety stock, reorder point or one-time order carries the demand's unit, and an order quantity carries the unit its arithmetic gives. The Reorder Point node reads a lead time with a time unit in days, as its label says. A function doesn't say which period its numbers cover, so a lead time with a unit is `#UNIT!` there.
- **Refusals:** an in-stock rate outside 0 to 1 (exclusive), a number below 0, or a cost outside the leftover value to the price is `#DOMAIN!`. A storage cost of 0 is `#DIV/0!`.

## Inventory Simulator

The Inventory Simulator node replays a demand list, one number per sales period, against an ordering rule. A sales period is a day, a week or a month, set in Edit Rules (`salesPer`). The card's labels, its rules list and its Frame name the period.

- **A period in order:** deliveries arrive, stock is checked and an order goes out, then demand comes in. An order placed in period `t` with a lead time of `L` arrives before the demand of period `t + L`, so it covers `L` periods of demand, as the textbook reorder point has it. A lead time that ends partway through a period rounds up.
- **When it orders:** on every period that is a multiple of the X in `Check stock every [X] days`, when stock on hand plus stock on the way, less what is owed, is at or below the reorder point.
- **How much it orders:** `Fixed quantity` orders the fewest whole order quantities that bring that position back above the reorder point. `Refill to max stock` orders the difference up to `Max stock`.
- **The max:** `Max stock` and `Order quantity` are two inputs, since an order quantity such as EOQ's is a size and a max is a level that has to cover the lead time. While `Max stock` is empty, a refill fills to the reorder point plus one order quantity, and in a reorder point search the max moves with the point. A given max leaves the order quantity unread, and `Fixed quantity` leaves the max unread.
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
- **Refusals:** a blank in the demand list is `#VALUE!` naming its position, since a period with no sales is 0. A number below 0, an order size of 0, a stock check interval of 0 and a `Target in-stock rate` outside 0 to 1 are `#DOMAIN!`. A stock check interval that isn't a whole number of sales periods is `#VALUE!` ([[error-values]]). The list holds at most 20,000 periods.

### Units

- Demand, the order size, the max, the reorder point and the starting stock share one unit, and the stock Frame, `Reorder point` and `Average stock` carry it. A plain number takes that unit.
- A lead time or a stock check interval with a time unit converts to the sales period, a month being a twelfth of 365.25 days. A plain number already counts periods. Any other unit is `#UNIT!`.
- `Target in-stock rate` is a plain number; one with a unit is `#UNIT!`.
- The costs are money, or money per unit of demand for the storage and shortage costs, and `Total cost, excluding goods` carries that money.

### The card and its popup

- The card keeps every number and every answer. The four choices (`Sales period length`, `Order size`, `Out-of-stock outcome`, `In-stock rate measure`) are in the Edit Rules popup ([[config-popups]]), and the card lists the ones in force under the same names. The numbers aren't repeated in the list.
- With a reorder point given there is nothing to find, so `Target in-stock rate` moves under a `Reorder point search only` caption, the measure leaves the list, and the popup says why.
- Costs and Stock (`Max stock`, `Check stock every [X] days`, `Starting stock`) are collapsible sections, open once one of their inputs is in use, and Stock with `Refill to max stock` too. An input the rules leave unread (`Max stock` with `Fixed quantity`, `Order quantity` once a refill has its max) stays in place, dimmed, and its tooltip says why. A collapsed card draws every input behind one pill.
- The strip draws stock over time with the reorder point as a dashed line and marks the periods that ran short in red.
- `Demand met` and `On-time restocks` show as percents and stay fractions.

## Labels

The labels are for someone who runs a shop and has never studied inventory or statistics; `DESIGN.md` § 7 has the wording rules. Times name their day, week or month, never "period". Trade words stay: demand, lead time, reorder point, safety stock, shortage cost. The textbook names (fill rate, service level, EOQ, newsvendor) appear once each, in help or in a node's name, so someone who knows them can find the node.

## The example

Rosa runs a bike shop and does its ordering. Every node in the pack is on the canvas, with its numbers in its fields or wired in from ordinary cards. No Expression or Computed Column stands in for one (`packSeeds.test.ts` checks every pack's example).

- Each group is one question, its note asks it, and its last card answers it: what the whole shop needs to order today and what that costs with each supplier, the reorder point for helmets, how many to order at a time, whether that reorder point holds up against last year's sales, and how many winter gloves to buy.
- Helmets sell in bursts, so Reorder Point's answer (34) restocks on time 81% of the time where 95% was asked, and Inventory Simulator finds 42. Reorder Planner finds 42 from the till's export on its own. Today's stock of 38 sits between 34 and 42, so the choice of card changes the answer.

The recipe is in `scripts/gen-pack-seeds.test.ts`, with every card placed by hand there.
