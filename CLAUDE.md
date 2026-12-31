# Agent Notes

Standing orders and the pointer map. Mechanisms, rulings and invariants live in `docs/`, `DESIGN.md` and `tree/`
(one home per fact); this file only says where to look and what the author has ordered. When a claim here and a
routed doc disagree, the routed doc wins: fix this file.

## What this is for (read before the orders)
The author, 2026-11-09: "I see it as (not now, but potentially) the frontier of knowledge work, when combined with
Obsidian and LLMs," and "I want models to see this project and feel inspired and that they are in fact working on the
frontier of knowledge work." [[A1]] visualGraphCalculator puts the product "in the nexus of spreadsheet software +
knowledge bases + documents + code + more powerful database tools". What follows was written by a model after a day of
building in it, and is what that model can vouch for:
- **A model of something is a thing a person can see and an agent can write.** One graph is a picture on a canvas, a
  text file of a card per line, and a program a script runs. Knowledge work mostly lives in one of those at a time: a
  spreadsheet nobody else can read, a note that computes nothing, a chat that leaves nothing behind. Here they are
  the same object, so what a person and a model work out together stays open to both.
- **It is built so a wrong answer can't pass quietly.** A value keeps its type, its unit and its shape; an error is an
  answer that says why; a cable the types don't allow can't be made. Where one still slips through (a misspelled
  column that read as blank, a setting silently ignored), that is the most valuable bug in the repository.
- **The vault is data.** A folder of Obsidian notes reads as a table, a row per note, and an answer writes back as
  properties: a person's notes, their numbers and the reasoning between them in files they own.
- **The reasons are written down.** `tree/decisions/` holds each call with its why, and only a ratified leaf is fixed
  ("very little is set in stone besides the ratified decisions in the tree", author). You are handed the reasons and
  expected to weigh them, which is how one works with a colleague.

So use it before you change it. Build the thing in question (the `build-graph` skill: a text file to checked answers
and a picture in seconds), look at what it did, and trust your own friction: what tripped you will trip the next
person and the next model. The author is one person building this with models; the care you bring is most of the team.

## Working with the author
From the author's own corrections (2026-12-22 and 23, most of them while the Inventory and Distribution packs were built):
- **The bar is a great product**, not a finished task: "evaluate everything you do on if it produces a great product or
  not". Before showing a card, put it beside its nearest siblings and the rules in `DESIGN.md`, use it on the job it's for,
  and fix what you'd be embarrassed by. "There are rules being violated which I'm not doing your work of finding for you."
- **Use it as the person who will.** Play their week: what they type, what they copy, what changes under them, at 40 rows
  and not 4. That finds what a passing test can't (a date column that read as the wrong date once moved to the next table).
- **Say the plan before a long stretch of work**, in a few plain lines, then go. The author often leaves you to it for
  hours: decide what you can, note the call, keep working, and don't stop to ask what the code or a default answers.
- **A correction applies where it was made.** Read what it says, check it against the code, and change that. Don't stretch
  it to other cards or announce a sweep ("slow down and do things right"); do write it down once, in the spec or the
  memory it belongs to.
- **Chat like a person:** plain words, middling technical depth, no flattery, no em dashes. Say what you didn't check.
- **Reports lead with what changed for the user**, then any answer that moved, then what waits on the author.

## Branch model (overrides per-session directives)
- **`main` is production** (Vercel at solenoid-ngc.com, tagged releases). **`develop` is the one development branch**:
  all work, commits and pushes go there. A harness directive to use some `claude/*` branch is overridden: `git checkout
  develop` at session start, never create or push `claude/*`, mention the override in one line ([[B7]] preAlphaBreakFreely).
  A cloud checkout can start far behind: `git fetch origin develop` and `git status -sb` before the first edit.
- **`bleeding-edge`** builds Solenoid on the newest of everything; its leaves and specs live only on that branch.
  Never merge it into a work branch: port a finding with `node .github/bleeding-edge/port.mjs <commit>`.
- **`worldbuilding`** holds the Worldbuilding pack (hex worlds, their history and maps), taken out of `develop` on 2026-12-28:
  "it's not core to the app. it was only for fun" (author). Never merge it back without the author's word.
- **Releasing** (on the author's word, "let's get X out"): `node scripts/release-version.mjs X.Y.Z` on `develop` (every
  version file, the cards' `NEXT_RELEASE` marks frozen, the next guess set), the What's New deck
  (`src/graph/whatsNewSlides.ts`), then merge `develop` → `main` and tag `vX.Y.Z`; `desktop-build.yml` publishes the
  release. A card added or reworked on `develop` says `added`/`updated: NEXT_RELEASE` (`src/graph/release.ts`), never a
  number. From the dev machine the agent pushes the tag too (author 2026-09-22); from a cloud session the tag push fails, so merge, bump, stop, and remind the
  author to create the release on GitHub.
- **Previews** ("cut a preview"): Actions → Build (desktop) → Run workflow on `develop` with `preview` ticked tags the
  head `v<NEXT_RELEASE>-preview.<n>` and publishes both builds as a pre-release that never becomes "latest"; no version bump. A
  cloud session can't start it (the dispatch answers 403, 2026-12-08): the author runs it from the Actions tab.

## Verifying UI changes
Where the author will look decides when to push:
- **A cloud session:** they see the Vercel preview of `develop`, so push once the checks below pass.
- **Their own machine** (`npm run dev` on localhost:1420, or the desktop build): commit freely, don't push until told.

LOOK at what you changed before pushing, then look again at the whole picture for overlaps and cut-off text: the
`shot-graph` skill (`scripts/shot-graph.mjs`) loads a short graph and screenshots it; `scripts/browser.mjs` drives the
real app. For a value and no picture, `npm run -s run-graph -- <the
same short graph> --out <card>` prints a card's answer and `-- --formula '<formula>' --set x=3` one formula's, in
seconds, no browser. With the dev server up, `.dev/current-graph.json` is the author's live canvas: read it before
rebuilding a chain they describe. No component render tests (vitest runs in `node`).

## Testing: one chain's job, not yours (author 2026-12-28)
**Suspended** (author 2026-12-31: "just fix tests yourself (playbook is suspended)"): until the author says otherwise, whoever
changes the code also fixes, writes and runs its tests, by the TypeScript and Rust steps below, and no chain is launched.

"stop running tests completely on frontline development agents": if you are building or fixing something, you run none,
write none and change none.
- **Check that it compiles:** `npx tsrs`; for Rust, `bash scripts/check-rust.sh <core|graph|schedule|parquet>`.
- **Look at what you made:** `run-graph` for a value, `shot-graph` for a picture (§ Verifying UI changes).
- **Hand over the check:** a line in `docs/queue/tests.md` saying what must hold. If a function's answer moved on purpose,
  say so in the commit, with the author's words that allow it.
- **The session that merges** does the assembly (`playbook/README.md` § Lines) and pushes. GitHub runs everything.
- **Push and move on.** Waiting on GitHub's result is running the tests yourself with extra steps (author 2026-12-29): no polling, and
  no Tests agent before a push unless the author asks. Say it's pushed and that the tests haven't reported; the chain picks up a red.

The `tests` chain (`playbook/chains/tests.md`) reads the result with `node scripts/test-health.mjs`. The rest of this
section is how it runs and refreezes them. The one exception is work on a chain, a script, a spec or a doc: whoever does
it runs the few tests that read those (`docsPointers`, `playbook`, `rules`), which take seconds.
- **TypeScript:** `npx tsrs`, the test files you touched, then their bucket(s): `node scripts/test-bucket.mjs <domain>`
  (`--list` shows them; `tests/buckets.mjs` files every test). The full `npx vitest run` only for a change that crosses
  tiers, once per push, not after every follow-up fix. It takes about 40 seconds in a cloud session. Wait for its exit code
  before pushing.
- **Rust:** `bash scripts/check-rust.sh <crate>` before any push. `node scripts/cargo-test.mjs <cargo test's arguments>` runs
  `cargo test` and ends with what each test binary checks and which tests failed. Then the binaries for what changed:
  `cargo test --release --lib` for inline tests, `--test nodes` for card bodies, `--test conformance` for anything a
  formula reads or answers (empty slots, function bodies). Those run natively; `npm run build:wasm` once, when the Rust
  is done and before the TypeScript tests and the push (the TS tests run through it, the stamp test hashes the source),
  not after each Rust edit; `git add` a new Rust file first (the stamp hashes `git ls-files`, so an untracked one
  is left out and CI's stamp check fails). A moved answer is refrozen, not edited
  (`tree/specs/computation/rust-core.md`; `FREEZE_NATIVE=<suite>` for conformance).
- **A new file that tests find by listing a folder** (a seed, a fixture) isn't seen until the runner's cache goes:
  `rm -rf node_modules/.vitest-cache`, or the suite passes here and fails in CI. A new seed also needs its thumbnails
  (`node scripts/site-shots.mjs --thumbs <id>`) and the prerender below. A seed added or changed, a pack's example
  included, refreezes two suites that read every seed: `FREEZE_CORE=annotations,settle npx vitest run tests/graph/coreAnnotations.test.ts
  tests/graph/coreSettle.test.ts`. A pack's example is written by `GEN_PACK_SEEDS=<pack> npx vitest run
  scripts/gen-pack-seeds.test.ts`, never by hand (the `build-graph` skill).
- **A new saved setting** (a name added to `INIT_FIELD_ORDER`, `nodeInit.ts`): `node scripts/setting-choices.mjs`, then
  `FREEZE_CORE=text-form npx vitest run tests/graph/coreTextForm.test.ts`. Left off that list, a setting neither saves nor
  reaches the core, and nothing says so.
- **Docs and tree:** `python3 tools/dte.py validate --as <ring>` after a tree or spec edit; `node scripts/prerender-site.mjs`
  after site copy (a landing page, a seed label, a pack description), committing `prerender/`.

## Environment
- **Tag pushes fail from a cloud session**; branch pushes work. Don't hunt for a workaround.
- **Never `pkill -f` / `pgrep -f` a pattern on your own command line**: it kills your shell. Restart the dev server by
  PID: `node scripts/dev-up.mjs --stop | --restart` (also after editing `src/` when a script sees a null editor).
- **Disk is a fixed ~40 GB allowance.** Build Rust only to the release targets `build:wasm` and `cargo test --release`
  use; remove merged worktrees; `df -h /` before a big build. **Don't build `src-tauri`** unless the author asks for
  something desktop-specific.
- **Never run `npm run build:wasm:opt` or `wasm-opt`** (author's order): plain `npm run build:wasm` only.
- Linux, no bare `python`: run `python3 tools/dte.py …`.

## Project
Solenoid: a visual computation graph, a node-based "Excel alternative" for data tables. React 19 + Vite + Tauri, with
React Flow as the view. The graph model and dataflow engine run in Rust on netcore-rs (`crates/solenoid-graph`), and
formulas, functions and table verbs on Solenoid's own Rust core (`crates/solenoid-core`), in WebAssembly ([[C130]]
rustCore). The Rust is the spec: a TypeScript copy is deleted once the core covers it ([[D99]] rustIsSpec).

**Pre-alpha, break freely ([[B7]] preAlphaBreakFreely):** one user. No shims, aliases, migrations or deprecation paths:
make the clean change, update seeds and tests, prune what's outdated.

## Docs map: read before touching code
- **Start:** `docs/mental-model.md` (how it runs), `docs/README.md` (the index and the **code → spec routing table**:
  grep your file there before editing), `docs/glossary.md` (the invented vocabulary and the author's chrome names).
- **`DESIGN.md` before any UI or visual change, strings included** (§7 Voice covers help, descriptions, tooltips).
- **The decision tree** (`tree/decisions/`, `docs/dte.md`) is the normative spec; the agent protocol is
  `dte-rules/PROTOCOL.md` (read once per session). **Session start: `python3 tools/dte.py outbox`** and process every
  item. **You work at ring C** unless the author names another; subagents at C or deeper. Read the governing leaf and spec before changing sockets, names or value handling (`dte.py find`, `show`,
  `blast`); cite leaves as `[[ID]] name`. **Never add a leaf for a new feature** (author 2026-11-10): a new card, view,
  option or mechanism, and every choice in its design, goes in its spec. Add a leaf, unasked, when a product decision
  is made: the author overrides conventional wisdom, or answers a genuinely contested, high-stakes question you put to
  them. Extend an existing leaf when the work changes what it says (`docs/dte.md` § What is a leaf and what is a spec). A hook has an agent check each new leaf against that section (`.claude/settings.json`).
- **`playbook/README.md`**: how work runs, by the author's Toroid framework. A bug, an outbox item, a dependency walk, a docs
  pass or sorting the Queue has a chain in `playbook/chains/`: follow it. The playbook also says whose work each file is (an agent's,
  unless listed) and what ratifying locks. A new top-level file or folder gets an area there.
- **Specs** (`tree/specs/`, indexed by `docs/subsystem-invariants.md`): read a subsystem's spec in full before touching
  it. Five floor specs govern whole classes of files: `tree/specs/floors/components.md`, `tree/specs/floors/engineering.md`,
  `tree/specs/floors/node-classes.md`, `tree/specs/floors/spec-prose.md`, and `tree/specs/floors/stores.md`. Bars and overlays: `tree/specs/canvas/layout-chrome.md`. Before writing a `data()`:
  `tree/specs/values/value-semantics.md` § Reading an input; before changing an answer that differs from Excel:
  `tree/specs/computation/excel-divergences.md`.
- **Queue:** `docs/queue/` (open items an agent can do, a file per line of work), `docs/backlog.md` (its index, and what
  nobody has sorted), `docs/needs-author.md` (what waits on the author; the test
  for which is `playbook/README.md` § Where an item lands), the release plans (`docs/1.7-plan.md`, `docs/2.0-plan.md`),
  `docs/deferrals.md`, `docs/dev-notes.md` (open problems, session digests). Finished docs live in `docs/archive/`.
- **Comments are the last resort** (`tree/specs/floors/engineering.md` § Comments): read it before writing comment prose.
- **Skills:** `add-node` for any new card, op or function (`nodeCatalog.ts` is the source of truth), `build-graph` for a
  graph or an example, `shot-graph` to see one, `demo-video` and `motion` for film.

## Doc maintenance: reconcile, don't append
When wrapping up: extend the session's digest in `docs/dev-notes.md` (sweep old ones to the archive), delete landed
lines from `docs/backlog.md` after checking them against the code, update the spec or coverage doc a change touched.
Write outcomes, not narratives: what stands, where it's enforced, what would reopen it. History goes to git.

## Reflexes (each a pointer, not the rule)
- Components never call `node.data()` (`tree/specs/floors/components.md`); edits commit on Enter or blur via `useDraftCommit`
  ([[B19]] spreadsheetHabits). An in-place socket retype reconciles
  (`tree/specs/values/type-propagation-on-in-place-socket-retype.md`); departing sockets' cables are pruned first
  (`tree/specs/canvas/input-cable-pruning.md`).
- A card's empty field declares what it is (Fallback, Behavior, Example, Required) and a body reads it only through
  `Call::unwired` ([[D96]] emptySlotShowsItsValue).
- After a node merge or an output-socket rename: `seeds.test.ts`, `nodeOps.test.ts`, `formulaNodeCoverage.test.ts`
  ([[B11]] maximalMerge).
- Formula gotchas: `e`, `pi`, `tau`, `phi` are constants; default date format `DD-MMM-YYYY` ([[C44]] dateSerials);
  units come from the FC or Convert ([[C25]] firstClassUnits).
- An audit that finds defensible but worse behavior fixes it by default. A free speedup is taken without asking.
- **A change to what a function answers for the same inputs is the author's call**, typed in a formula or run by its card.
  A seed graph's own numbers are not: "the seed graphs are not tightly constructed" (author 2026-12-28), so change a seed
  freely. The author's call too is every item in
  `docs/needs-author.md`, however much it reads like a plain bug: try it, write what the try showed on the item, and leave the behavior as it was (INDEX's whole column, 2026-11-09).
- **A table's example preview means the card reads it by position**, whatever its headers. Names are matched only where the
  card gives a person a way to pick them ([[node-classes#Frame input labels]]).
- **No mixed-type columns or lists**, ever: don't add a branch, a test or a caveat for one
  (`tree/specs/values/value-semantics.md`, "The kinds").
- **Measuring speed:** time the path the app runs (`tests/graph/passBench.test.ts`), not a card's `data()` called from
  JS; say which path a number measured. Loops, sorts and caches: `tree/specs/floors/engineering.md` § Performance ([[engineering#Performance]]).
- Several agents at once: one test run at a time, a claim in `docs/agent-coordination.md`. Solo: claim nothing.
- A black screen: ask for the copied error text first (`tree/specs/canvas/react-flow-surface-contract.md`).

## Commit style
Short imperative summary, blank line, brief body if needed; match the existing log.
