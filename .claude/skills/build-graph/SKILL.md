---
name: build-graph
description: Build a Solenoid graph from a request ("make me a loan model", "chart these sales by region") as a text-form file, then check it, run it and screenshot it without opening the app by hand. Use when asked to author, extend or debug a graph, a seed or an example, or to answer a question by computing it in Solenoid.
---

# Build a graph

A graph is a text file, one card per line. Four commands take it from an idea to checked answers and a picture; none
needs the app open, and a whole round is a few seconds.

1. **Find the cards you need.** `npm run -s ai-grounding -- --list` prints all of them, one line each (class, name, what
   it does): grep it. `npm run -s ai-grounding -- --card join sortframe` prints those cards' entries in full: sockets,
   the columns each table input takes, settings and each setting's choices, ops. `npm run -s ai-grounding -- --guide`
   prints the text form's grammar and the socket types: read it once. The whole document is over 150 KB.
2. **Write the file** (`<scratch>/model.txt`):

   ```
   Price: ValueInputNode label="Price" value="25"
   Qty: ValueInputNode label="Qty" value="4"
   Total: ArithmeticNode op="mul" a<-Price.value b<-Qty.value
   ---
   { "v": 2 }
   ```

   `Name: Type setting=<JSON> str:input="typed text" lit:input=<number> input<-Other.output`, then `---` and the
   sidecar. A table is a `FrameInputNode` whose `frameText` is a JSON string of columns
   (`[{"name","type","values":[…]}]`, dates as `"YYYY-MM-DD"`). Positions are optional.
3. **Validate:** `npm run -s validate-graph -- model.txt`. It refuses what the app would silently drop or ignore: an
   unknown card, setting, setting value or socket, and a cable the sockets don't allow, each with the line and the
   nearest right name. Fix until it prints `OK`.
4. **Run:** `npm run -s run-graph -- model.txt --out Total` prints that card's outputs as plain JSON (a table as its
   rows, dates as ISO text). `--set Qty=10` types into an input card first, so one file answers what-ifs;
   `-- --formula 'PMT(rate / 12, 60, 10000)' --set rate=0.05` answers one formula with no file (a variable also
   takes a list, `--set v=[1,2,3]`, or a grid, `--set 'm=[[1,2],[3,4]]'`).
   `--vault <path>` gives the Obsidian cards a vault (`demo-vault/` is one), so `VaultFolderNode folder="Tasks"` reads
   a folder of notes as a table, a row per note with its properties.
   `--data <folder>` gives Local File its data folder: `LocalFileNode fileName="monthly/*.csv"` reads every matching
   file as one table with a `File` column.
5. **Look:** `node scripts/shot-graph.mjs model.txt --out model.png` lays it out in the real app and prints every
   card's text (the `shot-graph` skill has the steps for clicking, typing and popups).

## What trips people up

- **A whole table never enters a formula or a value input.** Pull a column out (`GetColumnNode`, out `values`) or
  aggregate first; for a per-row calculation use `ComputedColumnNode` with `expr="@Qty * @Price"`.
- **A setting is not always `op`.** GROUPBY, Rollup and Group Lists take their aggregator as `agg`; the grounding's
  line for the card names the field (`- agg: …`, `- how: …`).
- **A setting takes the kind of value the card keeps it as.** Value Input keeps its entry as text, so it is
  `value="3"` and never `value=3`; `validate-graph` refuses the wrong kind and prints the right form.
- **Extensible rows are keyed** `v0`, `v1` (lists), `column0`/`value0` (filters, SUMIFS), with the per-row test in
  `condConfig={"0":{"op":"gt"}}`.
- **Cards are named three ways.** The text form's `Name:` is what cables, `--set` and `--out` use; `label` is the
  title on the card; the class name is the type.
- **A name a formula doesn't know is an input.** `expr="@Amt * Price"` on a table with no Price column makes `Price` an
  input socket that reads 0 until something is wired or typed into it (`lit:Price=3`). Write a column as `@Price`: a
  wrong one then answers `#REF!` instead of 0.
- **A table input's columns go in the order the card's reference shows** (`- table shipments: Location, Item, …`): most
  cards read them by position. Keep the headers too, since a few optimizer cards still match names, and Reorder Planner
  and its kind take the names in settings.
- **An error is an answer.** A card that can't compute prints `{"error": "#REF!", "message": …}` with the reason, and
  everything downstream of it prints the same error: read the first one.

## A seed or a pack's example

It's the first thing someone sees of the cards, so it's judged as a product, not as a test:

- **Use the real cards**, under the names the Add menu gives them, with ordinary cards (AVERAGE, IF, ROUND) for the steps
  between. An Expression calling the card's own function hides the thing being shown (author, 2026-12-23).
- **Tell whose problem it is**: a named person, a named business, a Note that says what they need to know, and a Group per
  question. Titles are nouns, values are believable, and the answer is interesting (something is late, something is short).
- **A pack's example** is a recipe in `scripts/gen-pack-seeds.test.ts`; write it out with
  `GEN_PACK_SEEDS=<pack> npx vitest run scripts/gen-pack-seeds.test.ts`. Any other seed is a JSON save in
  `src/graph/seedGraphs/`.
- **An Expression is for a formula no card is** (author 2026-12-29): one step is its own card (`budget - spent` is Subtract,
  `years * 12` is Multiply with a typed 12, `SUMIFS(…)` is the SUMIFS card, which reads the table and needs no Get Column).
  A ROUND around one step is that card into a Round card. Keep an Expression for a real formula, or where the formula is
  what the seed shows.
- **A seed's layout is the tidy's**: `node scripts/tune-seeds.mjs <id>`, never positions placed by hand (author 2026-12-29).
  It sorts cards into columns, so a cable passing behind a card or a box sitting low beside a tall column is normal.
- **Collapse a small step whose answer the next card already shows** (a Sum feeding a Report), then tidy. It is a judgment
  per card, not every card with a cable out (author 2026-12-29).
- **Shoot it, then read the picture**: overlaps, cut-off labels, crossing cables, a figure with nothing in it. Then the
  thumbnail, refreezes and prerender in `CLAUDE.md` § Testing.

Outside this repository the same loop is one file: `npm run build:cli` makes `dist-cli/solenoid.mjs` (plus the engine's
wasm beside it), and `node solenoid.mjs guide | cards | validate | run` needs only Node.

To hand the result to the author, save the JSON the app opens: `npm run -s validate-graph -- model.txt --json > model.json`.
