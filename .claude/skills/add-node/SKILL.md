---
name: add-node
description: Add or rework a card (node) in Solenoid, an op on an existing card, or a formula function with its card. Use when asked to add a node, op, Excel function or pack card. Covers deciding what shape it takes, the class, the Rust body, the component, registration, the Add menu, and how to judge the result.
---

# Add a Solenoid card

A card is a class (sockets and saved fields), a Rust body (the computation), a component (often one line), and a
catalog entry. Those are quick. What makes a card good is deciding its shape first and judging it as its user after.

## Decide the shape first

1. **Find its siblings and read two of them** (`npm run -s ai-grounding -- --list` prints every card on a line). A new
   card behaves as they do: how it takes inputs, names settings, shows an empty field, reports an error. Then read
   `DESIGN.md` (§5 Components, §7 Voice) and `tree/specs/floors/node-classes.md`.
2. **An op of an existing card isn't a new card** ([[B11]] maximalMerge). Add it to that family's op union, its Rust arm
   and its `…_OP_META` table, the one place an op is named: the card's dropdown and the Add menu's search both read it,
   and its `satisfies Record<XOp, …>` makes `tsc` say what's missing. The big families: `MathFnOp` and `ArithmeticOp`
   (`scalar.ts`, `unitValue.ts`), `ComparisonOp` and `BooleanOp` (`logic.ts`), `ReduceOp` (`list.ts`).
3. **A card for a formula function is a direct card**: its own class, labeled inputs, the answer, its body running the
   function through `function_value`. Never an Expression or a preset whose formula only calls that function (author,
   2026-12-23: "beyond the pale").
4. **A relation people rearrange** (physics, chemistry, geometry) is one locked Equation preset in a pack, not a class
   (`src/graph/packs/*.ts`, `docs/pack-architecture.md`).
5. **Tables:** an input that shows an example preview (`static frameHints`) is read **by position**, whatever its
   headers. Match by name only where the card gives a person a way to pick columns, such as the columns popup
   (`tree/specs/canvas/config-popups.md`). When one card's output is meant to feed another's table, give both the same
   leading columns in the same order. There are no mixed-type columns: don't handle one.
6. **More than about six settings, or fields that repeat per column,** belong in a popup and not on the card.

## Scaffold

```
node scripts/new-node.mjs <PascalName> [--template element|list|reduce] [--kind math|list|logic|...]
```

It writes the component and prints the class, the Rust body and each registration line to paste. Skip it for a card with
a hand-written component.

## The places

1. **Class** → a file in `src/graph/nodes/`, by cohesion with the family it extends (`nodeClasses.ts` already
   re-exports them; a new file needs a line there). `data()` is `return nodeOnCore(this, inputs)` and nothing else.
   - **Sockets** come from the factories in `nodes/shared.ts`. An element-wise operand takes its family's combo
     (`numListIn`, `strComboIn`, `dateComboIn`, `logicalComboIn`, `complexComboIn`), so a list works wherever a value
     does. The scalar rung is for a setting: a window size, a separator. Wildcards and new socket types:
     `tree/specs/values/socket-lattice.md`.
   - **`static socketDocs`**: one plain sentence for a socket its label doesn't explain. Most need none.
   - **`static frameHints`**: an example table for each frame input, 3 to 5 full rows, columns in the label's order.
2. **Body** → `crates/solenoid-core/src/nodes/<family>.rs`, reached from the family's `run()` by class name
   (`tree/specs/computation/node-bodies.md`). A class whose `data()` is only `nodeOnCore` also goes in `nodes::DIRECT`,
   kept sorted. `git add` a new Rust file before building the wasm.
   - **Reading an input:** `c.read(key)` for a value, `read_role` for a setting. A wired blank does what the input's
     role says (`tree/specs/values/value-semantics.md` § Reading an input).
   - **Errors:** an incoming error short-circuits before the body runs unless the class is in `SEES_ERRORS`. For the
     card's own failures answer `err(ErrorCode::…, "…")` with a message that says what to fix, naming the row or item.
     Never a NaN, and never a quiet blank for a name that matched nothing: count it and show the count.
   - **Units:** bare magnitudes arrive unless the class sets `unitAware = true`.
   - **Dates** in a column are day serials (`V::Num`) in a column typed as dates.
   - **A new function too** touches the call table, arity, argument roles and units: the whole map is
     `tree/specs/floors/node-classes.md` § A new function across the app.
3. **What an empty field is** ([[D96]] emptySlotShowsItsValue): every field is a Fallback, a Behavior, an Example or
   Required, declared once: a setting through `static inputRoles`, anything else as a row in `EMPTY` or `EMPTY_BY_OP`
   (`nodes/fields.rs`), and the body reads it only through `Call::unwired`. No hidden defaults. A field that appears
   only after a mode switch isn't swept by the tests, so declare it by hand.
4. **Kind and width** → `src/graph/nodes/kind.ts`: `nodeKindOf()` gives the accent; `nodeWide` and `nodeXWide` the
   width tiers. A label that gets cut off means the next tier or a shorter label.
5. **Component** → `src/graph/components/<Name>Node.tsx`, exported from `components/index.ts`. Inputs and one answer is
   `makeNodeComponent<FooNode>((n) => n.cachedResult)`; addable rows use `makeExtensibleNodeComponent`; anything else is
   written against `NodeShell`. Read a sibling's for `OpSelect`, `SegToggle`, `ValueDisplay`, `InlineOutputRows`,
   `MeasuredSocketRow` and `useNodeField`, and `tree/specs/floors/components.md` for the rules: never call `node.data()`;
   text commits on Enter or blur through `useDraftCommit`; a pick applies at once.
6. **Registry** → `src/graph/nodeRegistry.ts`, one row in `NODE_COMPONENTS`.
7. **Catalog** → `src/graph/nodeCatalog.ts` (a pack's card: its file in `src/graph/packs/`). Say `added: NEXT_RELEASE`,
   or `updated: NEXT_RELEASE` on a reworked card. The description is the hover tooltip and the Function Reference entry.
   Everyday words people would search go in `CARD_TAGS` (`catalogTags.ts`). An Excel function's names go in
   `nodeExcel.ts`, or inline as `excel: [...]` on a pack card.
8. **Tests** → `tests/graph/nodes/<file>.test.ts`, mirroring the class's file: the normal answers, each error, the empty
   fields, and a save round trip. `scripts/test-bucket.mjs` needs a new test file listed in `tests/buckets.mjs`.
9. **Spec** → the subsystem's spec says what the card does and why ([[C130]] rustCore puts the behavior in Rust; the
   spec carries the reasons). A new card never gets a decision leaf.

## Saved settings

- `extractInit` saves only the names in **`INIT_FIELD_ORDER`** (`nodeInit.ts`). Reuse a name that fits (`op`, `mode`);
  append a new one, never reorder. **A setting left off the list neither saves nor reaches the Rust body, and nothing
  says so.** After adding one: `node scripts/setting-choices.mjs`, then
  `FREEZE_CORE=text-form npx vitest run tests/graph/coreTextForm.test.ts`.
- Type a fixed choice as a union (`"after" | "before"`), never `string`: the validator and the AI grounding read it.
- A field that isn't saved on purpose is classified in `persistenceSweep.test.ts`.
- `literals` and `stringLiterals` are declared only on a class whose card edits those values, since the declaration is
  what lets a save load them.
- A config object (a per-row map) needs its own deep copy in `extractInit`, live rows only: follow `condConfig`.
- A mode that swaps sockets rebuilds them in `_rebuildSockets()` and drops departing cables first
  (`tree/specs/canvas/input-cable-pruning.md`); INTERPOLATE is the model for list against table.

## The words

Say what the card does out loud, to someone who isn't an expert, and lift the wording from that. Then:

- **Labels, choices, columns and titles are nouns** ("Order window (days)", "Stock after shipments"), never a clause
  left open. Conversation goes in the help sentence.
- **Each one has to make sense with nothing around it.** Keep the trade words a business owner uses.
- Put a named thing in quotes in a help sentence. Never "chip", never the wiring, no em dashes.
- Go over it twice, on the real card. The full rules are `DESIGN.md` §7.

## Its example

A pack's example (and any seed) uses **the real cards**, under the names the Add menu gives them, with ordinary cards for
the steps between: never an Expression that calls the card's own function. Lay it out in Groups around a named person
with a job to do, one question to a group. The `build-graph` skill has the commands.

## Judge it, then verify it

**Look at it** in the app (the `shot-graph` skill), beside its siblings, light and dark, with real-sized data: 40 rows
and long names, every field empty, one error. Then use it for the job for a while: change an input the way the week
would, and follow what the person has to retype or copy. If something annoys you, fix it; that's the review.

Then, per `CLAUDE.md` § Testing:

1. `bash scripts/check-rust.sh core`, and `cargo test --release --lib --test nodes --test conformance` in the crate.
   Check each moved answer against the change before refreezing it.
2. `npm run build:wasm` once, then `npx tsrs`.
3. The full `npx vitest run`: a card crosses tiers, and the sweeps (`emptyFieldKinds.test.ts`,
   `formulaNodeCoverage.test.ts`, `persistenceSweep.test.ts`, `socketConnect.test.ts`, `uiCopy.test.ts`) are what catch
   a missing declaration.
4. `node scripts/prerender-site.mjs` after a pack description or a seed label.
