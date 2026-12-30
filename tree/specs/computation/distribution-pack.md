---
aliases: ["Distribution pack", "Distribution Planning pack"]
tags: [spec, computation]
---
<!-- [[B15]] leanCore, [[C79]] packActivationIsPresentation, [[C100]] chartIsAValue, [[D96]] emptySlotShowsItsValue, [[C25]] firstClassUnits -->

# Spec: Distribution Planning pack

Serves [[B15]] leanCore. This spec covers supplying a known set of locations on time: new restaurants, stores, job sites. What each location needs is known, so nothing here forecasts demand; that is [[inventory-pack]]. The question is where every piece is, and what to send or order by when.

- **The cost that shapes it** (author, 2026-12-23): being late costs far more than storing things early, since a restaurant without utensils makes no money. So the plan aims for everything to be on site well before the need-by date, warns while there is still time to act, and calls a location ready only when every item is there.
- **Files:** The pack is registered in `packs/distribution.ts` (disabled by default, group Analysis). It is named Distribution Planning because the Distributions node is about probability. The node classes are in `nodes/distributionPlan.ts` and their Rust bodies in `crates/solenoid-core/src/nodes/distribution_plan.rs` ([[node-bodies]]). Distribution Plan and Plan Changes draw in `components/DistributionNodes.tsx` with `LocationBars.tsx`. Location Board is a figure ([[chart-figures]]) drawn by `locationBoardView.tsx` over the pure `locationBoardLayout.ts`, and `supplyStatus.ts` holds the status names and colors the pictures share.

## The tables

They read by position, whatever their headers ([[node-classes#Frame input labels]]; author, 2026-12-23). Each input's example table shows its layout. `Layout` in `distribution_plan.rs` holds them:

| Table | Columns, in order | Needed |
|---|---|---|
| Location Needs | location, need-by date, then one per item | 3 |
| Warehouse Stock | item, in stock, lead time, safety stock; any after those go along to the order list | 2 |
| Supplier Orders | item, quantity, arrival date | 2 |
| Shipments | location, item, quantity, arrival date | 3 |
| Shipping Times | location, days | 2 |
| Plan (Location Board, Plan Changes) | the first seven of Distribution Plan's own | 7 |

- **Refusals:** Too few columns is `#SHAPE!`, and numbers or dates where they don't belong is `#VALUE!`. Both say what the table takes, in order, and the second names the column and a cell that doesn't fit. An empty column has no type to be wrong.

## Distribution Plan

The Distribution Plan node takes what every location needs, and optionally the warehouse's stock, the supplier orders still to come, the shipments so far and the shipping times. It says where every item for every location is, and by when to send or order the rest.

- **Needs are a grid** (author, 2026-12-23: "maybe the input should just be a Frame that allows varying amounts by location"): a row per location with its need-by date, and a column per item with how many it gets. Locations differ by typing a different number, and a new one is a new row. Nothing computes the amounts from a standard kit.
    - Every column after the second is an item and has to be numbers, so one stray word in it is an error and not a missing item. Anything else about a location, such as its latitude, belongs in a table of its own, joined after.
    - A blank or 0 is an item the location doesn't need. Locations with no amounts at all are counted as `Locations without items`, since they aren't in the plan.
    - A location twice is `#VALUE!` saying to give it one row, and a long table with an item column is refused for the words in its third column.
- **Where each piece is:** a need is filled in order from what has arrived at that location, what is on the way there, what is in the warehouse, and what suppliers still owe, soonest arrival first. What's left has to be ordered. Stock and orders go to the soonest need-by date first, whatever the row order, and an item with no date comes last.
- **Dates:** `Send By` is the need-by date less `Early arrival (days)` (14) and the shipping time. `Order By` is that less the item's lead time. A blank lead time is 0 days, since most of these items come quickly. Lead times come from the stock table, so an item it doesn't list has none.
- **Shipping time** is one number for everyone (7 days), or a location's own in `Shipping Times`, for a far one or one getting rush shipping. Only the unusual ones need a row.
- **Earliest Arrival** is the soonest the last of an item can be there, acting today: its truck's day, today plus shipping for what's in stock, the supplier's day plus shipping for what's on order, and lead time plus shipping for what isn't ordered. A location's `Earliest Ready` is its latest item's.
- **Status**, the furthest from done first. A line takes the worst that fits:

| Status | Meaning |
|---|---|
| `Late` | `Earliest Arrival` is after the need-by date. |
| `At risk` | It can still make it, but only by using up the early arrival days. An item already on a truck due before the need-by date isn't, since nobody has anything left to do. |
| `To order` | Some has to be bought. |
| `On order` | The rest is coming to the warehouse. |
| `To send` | The rest is in the warehouse. |
| `On the way` | The rest is on the way there. |
| `On site` | All of it has arrived. |

- **Supplier orders are a table, not a count,** so a supplier's delay has somewhere to go: change the day, and the locations it hurts show it. An order past its day is taken as due today and counted as `Overdue supplier orders`, since it either came in and needs deleting or needs a new day. One with no day is taken as here today and counted as `Supplier orders without a day`.
- **Safety stock** is the stock table's fourth column, the same idea and name as the Inventory pack's. The plan only keeps it: it buys back, today, whatever is missing once every location's needs are taken out. How many to keep is a person's number or an Inventory node's, since those work it out from daily sales and a few openings a year give none.
- **Plan** has a row per item per location, soonest first. Its columns never vary: `Location`, `Need By`, `Item`, `Quantity`, `Status`, `Earliest Arrival`, `On Site`, `On the Way`, `To Send`, `On Order`, `To Order`, `Send By`, `Order By`.
- **Location status** has a row per location: its need-by date, its worst item's status, `Earliest Ready`, `Waiting On` (the items at that status, three by name), the share of its items on site, a count of items in each status, and its earliest `Send By` and `Order By`. It counts items, not units, since forks and fryers don't add up. `Complete locations`, `At-risk locations` and `Late locations` count rows by that status.
- **Shipping list** has a row for everything in the warehouse that's spoken for, the soonest `Send By` first. It leads with the columns `Shipments` takes, so a row goes into that table as it is once it's sent. A column of any other date in fourth place would be read as the day it arrived.
- **Order list** has a row per item per order, the soonest `Order By` first: how many, when it arrives, when to order, and who it's for (`Needed For`: safety stock first, then the locations, three by name). It leads with the columns `Supplier Orders` takes, and keeps the stock table's columns after the fourth, such as a supplier.
    - `Arrival` in both lists is for sending or ordering on the day given, or today once that has passed.
    - An item's order opens on the day its first need is due, or today if that has passed, and takes everything due within `Order window (days)` (90) after. So a year's needs aren't all bought today because one location is close, and the same item isn't ordered every week.
- **Shipments:** a row whose arrival date is on or before the plan date has arrived. A later date or a blank cell is on the way. Without an arrival date column, everything shipped counts as arrived. Something a supplier sends straight to a location is a shipment too.
- **Stock count** (`counted`, on the card once stock and shipments are both connected) says what the stock table counts:
    - `Stock after shipments`, the default, is what's there now, as a warehouse system exports it. Sending something then means changing two tables.
    - `Stock before shipments` is what was there before any of them. The plan takes every shipment off, including ones to locations it doesn't know, so sending something is one new row and no arithmetic. An item with more sent than there was is counted as `Items with more sent than in stock`.
- **Left out, and said so:** shipments of something that location doesn't need are counted as `Unmatched shipments`. Needed items the stock table doesn't list are counted as `Items not in stock table`, supplier orders for an item neither the needs nor the stock table has as `Unmatched supplier orders`, and shipping times for a location with no needs as `Unmatched shipping times`. Each is most likely a misspelled name.
- **The plan date** is today while empty, so the node recomputes at midnight (`volatileDates.ts`).
- **Refusals:** an item twice in the stock table, a location twice in `Shipping Times`, a quantity with no location or item, and a cell that isn't a number or a date are `#VALUE!`. A need, lead time or shipping time below 0 is `#DOMAIN!`.
- **Units:** needs, stock, orders and shipments meet in one unit, which the answers carry. An item column with a unit beside one without is `#UNIT!`, since forks and liters of paint share the `Quantity` column. Lead and shipping times with a time unit convert to days.
- **The picture:** a bar for each of the ten soonest locations still missing something, its items split by status.

## Plan Changes

The Plan Changes node takes the `Plan` of two Distribution Plans, the old and the new, and says what's different. It is how a person who doesn't set the dates answers the one who does (author, 2026-12-23): change the dates in Edit Frame or a second table, plan that, and compare.

- **Changes** has a row per location that differs, the worst news first: a new or removed one, one whose date moved (`Moved up 21 days`), and one with new amounts. `Side effect` is a location nobody touched whose status got better or worse, or whose lateness changed, because of the others.
- A location that only went from one on-track status to another isn't a change, since there's nothing to tell anyone.
- **Summary** is the same news as text, a sentence each and a count at the end. A late one says the earliest day it can be ready, how late that is and what it's waiting on, so the answer to "can we open by then?" is a day and not a no.
- The card lists the first eight sentences, each with the status before and after as a swatch.

## The simulation

`distributionYears.test.ts` plays three years of ten openings a year, a day at a time. The world makes suppliers and trucks late, moves dates (60% of locations, 5 to 30 days up or 10 to 90 back) and wins locations on 20 to 45 days' notice (20%). The desk writes its tables and does only what the plan says: sends on `Send By`, orders on `Order By`. The delays are made up, so what counts is how the choices compare.

| Share of locations with everything on the day | 14 days early | 21 days early, one spare kit |
|---|---|---|
| Nothing slips | 100% | |
| Suppliers 3 days late on average, trucks 1, dates move | 79% | 98% |
| The same, suppliers 14 days late | 35% | 97% |
| The same, half of the locations won on short notice | 71% | 97% |
| The same, lead times three times as long | 51% | 92% |

- **Safety stock does the most.** One spare kit at 14 days early gives 96% where none gives 79%. A second adds nothing.
- **More early days help less once dates move:** 0, 7, 14, 21 and 42 days give 1%, 62%, 79%, 84% and 90% with no safety stock.
- **Bigger orders are a small safety stock of their own.** With no spares, order windows of 0, 30, 90 and 365 days give 72%, 73%, 82% and 81%, because a late win takes what another location's order brought in. With one spare kit the window changes nothing. 90 days gets all of that without buying the year at once.
- **Not built, because the simulation says they add nothing:** moving items from one location to another (no change), and letting a location that can't make it wait behind ones that can (a point). Both were tried while the order list still bought the whole year at once.

## Location Board

The Location Board node draws a plan as a grid: a row per location, soonest first, and a column per item. It is a figure, so it goes on a Dashboard, in a Report or through a Display, and a filtered plan draws only what the filter keeps.

- **A cell** is a check where everything is on site, otherwise how many are missing on the color of their status. A dot is an item the location doesn't need. Resting on a cell names the item, the location, how many are there and the date. The last column is items on site out of items needed.
- **Spotlight** (author 2026-12-23): a click on a location, an item's name or a status in the legend keeps it and fades the rest to 0.18, as a chart's legend does (`useSeriesSpotlight`, [[chart-figures]]). A second click clears it and a click elsewhere on the board's names moves it. It is a way to look and never saved.
- **Statuses** match without regard to case, and one it doesn't know is `#VALUE!` listing the ones it takes.
- **Fitting:** item names slant when they're wider than their columns. A number too big for its cell is left to the hover. With too many items for a readable cell each, a row becomes one bar split by status. With too many locations for the height, the soonest are drawn and a button counts the rest and opens the popup, which draws them all ([[chart-figures#What a figure shows at its size]]). The payload keeps 400 of each.
- **Payload** (`locboard`): `locations`, `due`, `items`, and three grids, `status` (an index into `SUPPLY_STATUSES`), `need` and `have`, `null` where the location doesn't need the item.
- **Options:** `title` and `fontsize`.

### The colors

Gold is buying and blue is sending: a filled box while it waits on someone to act (`To order`, `To send`), a thick border alone once it's moving (`On order`, `On the way`; author 2026-12-23: a darker fill was harder to tell apart). Green is on site. Red is `Late`, a border alone for `At risk`. Late cells also have a pale outline, so they don't rest on telling red from gold. `SupplyBox.tsx` draws every one of them, in the board, the bars and the legends. All of them come from the status tokens and the palette's blue, so they follow a theme.

## The example

Maya runs openings for a restaurant chain, on 2-Mar-2026. The first group is her table of needs, the second the plan, the board and a map with each restaurant in its status' color, and the third the lists she works from: what to ship and what to buy, each soonest first. Austin is complete. Nashville is at risk. Denver is late over one item, 2 fryers with 1 in the warehouse and a 21-day lead time. In the fourth her boss wants Chicago open by 27-Mar-2026: it can't be ready before 31-Mar-2026, and it takes the sign Phoenix was counting on. The recipe is in `scripts/gen-pack-seeds.test.ts`.
