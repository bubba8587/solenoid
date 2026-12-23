---
aliases: ["Distribution pack", "Distribution Planning pack"]
tags: [spec, computation]
---
<!-- [[B15]] leanCore, [[C79]] packActivationIsPresentation, [[C100]] chartIsAValue, [[D96]] emptySlotShowsItsValue, [[C25]] firstClassUnits -->

# Spec: Distribution Planning pack

Serves [[B15]] leanCore. This spec covers supplying a known set of locations on time: new restaurants, stores, job sites. What each location needs is known, so nothing here forecasts demand; that is [[inventory-pack]]. The question is where every piece is, and what to send or order by when.

- **The cost that shapes it** (author, 2026-12-23): being late costs far more than storing things early, since a restaurant without utensils makes no money. So the plan aims for everything to be on site well before the need-by date, warns while there is still time to act, and calls a location ready only when every item is there.
- **Files:** The pack is registered in `packs/distribution.ts` (disabled by default, group Analysis). It is named Distribution Planning because the Distributions node is about probability. The node classes are in `nodes/distributionPlan.ts` and their Rust bodies in `crates/solenoid-core/src/nodes/distribution_plan.rs` ([[node-bodies]]). Location Needs and Distribution Plan draw in `components/DistributionNodes.tsx` with `LocationBars.tsx`. Location Board is a figure ([[chart-figures]]) drawn by `locationBoardView.tsx` over the pure `locationBoardLayout.ts`, and `supplyStatus.ts` holds the status names and colors both pictures share.
- **Columns:** every column the nodes read is named in a field, with a usual name as its fallback ([[node-classes]] § Reading inputs, No column name is reserved). A column the table doesn't have is `#REF!` naming the field.

## Location Needs

The Location Needs node takes a table of locations, one row each, and a standard kit, one row per item, and answers a row for every item every location needs.

- `Goes to` names a kit column saying who gets the item: a location type, one location by name, or a blank cell for every location. Names match without regard to case or outer spaces.
- An item that reaches a location through several rows is added up, so an extra 20 forks for one location is a row of its own, and a negative row takes some away. An item that comes to 0 or less is left out.
- The answer keeps the locations' columns, then the kit's, without the `Goes to` column. A kit column whose name is taken gets ` (kit)` after it.
- Kit rows that reach nobody are counted on the card as `Unmatched kit rows`, since a misspelled type would otherwise drop an item from every location.
- A location listed twice and an item with a blank quantity are `#VALUE!`.

## Distribution Plan

The Distribution Plan node takes the needs, and optionally the warehouse's stock and the shipments so far. It says where every item for every location is, and by when to send or order the rest.

- **Where each piece is:** a need is filled in order from what has arrived at that location, what is on the way there, what is in the warehouse, and what is on order. What's left has to be ordered. Stock and orders go to the soonest need-by date first, whatever the row order, and an item with no date comes last.
- **Dates:** `Send By` is the need-by date less `Early arrival (days)` (14) and `Shipping time (days)` (7). `Order By` is that less the item's lead time. A blank lead time is 0 days, since most of these items come quickly. Lead times come from the stock table, so an item it doesn't list has none.
- **Status**, the furthest from done first. A line takes the worst that fits:

| Status | Meaning |
|---|---|
| `Late` | Something is past the last day it could still arrive by the need-by date, or is due to arrive after it. |
| `At risk` | Something is past its `Send By` or `Order By`, so it's using up the early arrival days, but it can still make it. An item on the way with no arrival date is at risk once those days begin. |
| `To order` | Some has to be bought. |
| `On order` | The rest is coming to the warehouse. |
| `To send` | The rest is in the warehouse. |
| `On the way` | The rest is on the way there. |
| `On site` | All of it has arrived. |

- **The early arrival days** are the answer to late suppliers and trucks. A location is ready only when its last item lands, so slips add up fast. With 12 items, suppliers slipping 3 days on average and trucks 1 (both exponential), 0 days early has nobody ready, 7 days 21%, 14 days 87% and 21 days 99%. With slips averaging 5 and 2 days, 14 days gives 32% and 28 days 93%. `distributionPlan.test.ts` keeps a smaller version of that check.
- **Plan** has a row per need, soonest first. It keeps the needs' own columns and adds the status, the five quantities and the two dates, replacing a column of the same name.
- **Location status** has a row per location: its earliest need-by date, its worst item's status, the share of its items on site, a count of items in each status, and its earliest `Send By` and `Order By`. It counts items, not units, since forks and fryers don't add up. `Complete locations`, `At-risk locations` and `Late locations` count rows by that status.
- **Order list** has a row per item to buy, added up over every location, the soonest `Order By` first. It keeps the stock table's own columns, such as a supplier, and counts the locations waiting on the item.
- **Shipments:** a row whose arrival date is on or before the plan date has arrived. A later date or a blank cell is on the way. Without an arrival date column, everything shipped counts as arrived. Warehouse stock is what's there now, so it already leaves out what was shipped.
- **Left out, and said so:** shipments of something that location doesn't need are counted as `Unmatched shipments`. Needed items the stock table doesn't list are counted as `Items not in stock table`. A need of 0 or blank is an item the location doesn't need.
- **The plan date** is today while empty, so the node recomputes at midnight (`volatileDates.ts`).
- **Refusals:** an item twice in the stock table, a quantity with no location or item, and a cell that isn't a number or a date are `#VALUE!`. A need or lead time below 0 is `#DOMAIN!`.
- **Units:** needs, stock, orders and shipments meet in one unit, which the answers carry. A lead time column and the two day settings with a time unit convert to days.
- **The picture:** a bar for each of the ten soonest locations still missing something, its items split by status.

## Location Board

The Location Board node draws a plan as a grid: a row per location, soonest first, and a column per item. It is a figure, so it goes on a Dashboard, in a Report or through a Display, and a filtered plan draws only what the filter keeps.

- **A cell** is a check where everything is on site, otherwise how many are missing on the color of their status. A dot is an item the location doesn't need. Resting on a cell names the item, the location, how many are there and the date. The last column is items on site out of items needed.
- **Any table works** that has a location, an item, a quantity, a date, a status and a count on site. Statuses match without regard to case, and one it doesn't know is `#VALUE!` listing the ones it takes.
- **Fitting:** item names slant when they're wider than their columns. A number too big for its cell is left to the hover. With too many items for a readable cell each, a row becomes one bar split by status. With too many locations for the height, the soonest are drawn and a line counts the rest. The payload keeps 400 of each.
- **Payload** (`locboard`): `locations`, `due`, `items`, and three grids, `status` (an index into `SUPPLY_STATUSES`), `need` and `have`, `null` where the location doesn't need the item.
- **Options:** `title` and `fontsize`.

### The colors

Gold is buying and blue is sending: strong while it waits on someone to act (`To order`, `To send`), faint once it's moving (`On order`, `On the way`). Green is on site. Red is `Late`, faint for `At risk`. Late cells also have an outline, so they don't rest on telling red from gold. All of them come from the status tokens and the palette's blue, so they follow a theme.

## The example

Maya runs openings for a restaurant chain, on 2-Mar-2026. One group makes the needs, one the plan, the board and a map of the restaurants, and one the lists she works from: what to ship and what to buy, each soonest first. Austin is complete. Nashville is at risk. Denver is late over one item, 2 fryers with 1 in the warehouse and a 21-day lead time, which is the point of the board. The recipe is in `scripts/gen-pack-seeds.test.ts`.
