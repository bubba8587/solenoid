# The playbook: how work runs here, by Toroid

[Toroid](https://github.com/bubba8587/toroid) breaks a software project into 13 areas and 11 processes, chained
together per job. This is Solenoid's Playbook, the area Toroid leaves each project to write: which files make up each
area, who made them, what ratifying means, and the chains agents follow. The framework itself (what an area owns, what
each process may do) is in `playbook/framework.json`, a copy of upstream at `425eba7`. Never edit the copy: a change
goes to the Toroid repo and the file is copied over again. [`dte.md`](../docs/dte.md) governs the Decisions area.

`tests/graph/playbook.test.ts` holds this page to the repository: every tracked file has exactly one area, and every
chain uses Toroid's own processes in an order Toroid allows.

## Areas

A folder covers everything in it, `*` stands for any part of one name and `**` for any depth. Where several patterns
match a file, an exact path wins, then a pattern with a `*`, then a folder; the longest wins within each.

| # | Area | Files | Its rules |
|---|---|---|---|
| 1 | Decisions | `tree/decisions/`, `docs/out-of-scope.md` | [`dte.md`](../docs/dte.md), `dte-rules/PROTOCOL.md` |
| 2 | Specs | `tree/specs/`, `docs/architecture.md`, `docs/subsystem-invariants.md`, `docs/socket-reference.md`, `docs/node-coverage.md`, `docs/pack-architecture.md` | `tree/specs/floors/spec-prose.md` |
| 3 | UX/User Flow | `src/**/*.tsx`, `src/graph/help/`, `src/graph/landing/`, `src/graph/seedGraphs/`, `src/graph/showcase/`, `demo-vault/` | `DESIGN.md` (§7 for wording), `tree/specs/floors/components.md` |
| 4 | Functional code | `src/`, `crates/`, `src-tauri/`, `obsidian-plugin/`, `packages/` | `tree/specs/floors/engineering.md`, `tree/specs/floors/node-classes.md`, `tree/specs/floors/stores.md` |
| 5 | Tests | `tests/`, `fixtures/`, `**/*.test.*`, `crates/*/tests/**`, `crates/*/benches/**` | `CLAUDE.md` § Testing |
| 6 | Playbook | `CLAUDE.md`, `.claude/`, `.mcp.json`, `docs/dte.md`, `docs/README.md`, `docs/agent-coordination.md`, `dte.cfg`, `dte-rules/`, `playbook/` | This page |
| 7 | Audit | `.dtecoverage`, `.dteignore`, `deny.toml`, `docs/settings-audit.md`, `docs/canvas-frame-cost-findings.md`, `.github/workflows/fuzz.yml`, `.github/workflows/rust-supply-chain.yml` | [`dte.md`](../docs/dte.md) § Coverage |
| 8 | Dependencies | `package.json`, `package-lock.json`, `**/Cargo.toml`, `**/Cargo.lock`, `.cargo/`, `rust-toolchain.toml`, `crates/vendor/`, `THIRD-PARTY-NOTICES.md`, `public/third-party-licenses-rust.txt`, `docs/knap-upstream.md`, `.github/bleeding-edge/`, `.github/workflows/bleeding-edge.yml` | [`backlog.md`](../docs/backlog.md) § Dependencies |
| 9 | Pure Visuals | `DESIGN.md`, `src/**/*.css`, `obsidian-plugin/**/*.css`, `src/logo/`, `public/favicon.svg`, `public/icons/`, `src-tauri/icons/`, `tools/solenoid-theme/` | `DESIGN.md` |
| 10 | Builds and releases | `.github/`, `index.html`, `page.html`, `public/`, `prerender/`, `src/graph/engineWasm/`, `src/graph/release.ts`, `src/graph/whatsNewSlides.ts`, `docs/release-notes*.md`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts`, `vercel.json`, `.gitattributes`, `.gitignore` | `CLAUDE.md` § Branch model |
| 11 | Tools/scripts | `scripts/`, `tools/` | `CLAUDE.md` § Environment |
| 12 | Docs | `docs/`, `README.md`, `PRODUCT.md`, `LICENSE`, `assets/` | `CLAUDE.md` § Doc maintenance |
| 13 | Queue | `docs/backlog.md`, `docs/queue/`, `docs/needs-author.md`, `docs/deferrals.md`, `docs/*-plan.md`, `docs/pack-composite-plans.md`, `docs/p7-walk.md`, `docs/self-hosting.md`, `docs/v2.0/`, `tree/decisions/inbox/`, `tree/decisions/outbox/` | `CLAUDE.md` § Doc maintenance |

**Who decides.** The author ratifies, holds ring A, answers what [`needs-author.md`](../docs/needs-author.md) asks, and
says when a release goes out. Everything else is the working agent's, at its ring.

**What runs on its own.** Every push runs the `Test` workflow, and the Rust ones when Rust changes. On a schedule, from
`main`: bleeding-edge upgrades daily, deep fuzzing and the Rust supply-chain check on Mondays. No agent runs on a
schedule: every chain is started from chat (the author, 2026-12-28).

## Provenance

**Everything here is agent-made and unratified unless this section says otherwise** (the author, 2026-12-28: "everything
in the repo besides a handful of copy strings … and decisions are agent provenance (i monitored and guided)"). The
label holds for whole files and isn't written in them. The author's guidance is not ratification.

| Exception | Provenance |
|---|---|
| `tree/decisions/` | Each leaf's own: `ratified_by` and its History |
| `crates/vendor/` | Outside source, with our changes listed in `crates/vendor/interim/PATCHES.md` |
| `dte-rules/`, `tools/dte.py`, `playbook/framework.json` | Copied from the author's own projects, which hold their provenance; never edited here |

- **A few copy strings are the author's own words** and aren't marked. Don't go looking for them. If the author says a
  string is theirs, treat it as human-made from then on.
- **New content carries the label of whoever made it**, so an agent's work needs no label. The author's words kept in a
  doc are quoted and dated ("author 2026-11-04"), which makes the quote human and leaves the text around it agent-made.
- **What the author said, in an agent's words, is the agent's.** Only a quote is the author's. A paraphrase tells you to
  look for the quote or ask.
- **Text copied from outside** says where it came from. A whole outside file gets a row above.

When recorded intent disagrees, the higher of these wins, and the conflict is reported either way:

1. A ratified leaf.
2. Anything else the author ratified.
3. The author's unratified words, a dated quote included.
4. Unratified leaves, the ring nearest A first, then specs and `DESIGN.md`, then the playbook (this page, `docs/dte.md`,
   `CLAUDE.md`, the skills).
5. Other agent work: code, tests, then docs and the queue.
6. An outside source.

## Ratification

There is one status, ratified, and only the author gives it, by naming the thing: "ratify C24", "ratify the value
semantics spec". Agreeing with a proposal or choosing an option ratifies nothing.

- **A leaf** is ratified as [`dte.md`](../docs/dte.md) § Solenoid practice says.
- **Any other file** gets a row in the table above with its path, "Ratified by the author" and the date, in the commit
  that acts on the instruction. No file has one yet.
- **A ratified thing is locked to agents.** Changing its content, moving it or deleting it takes the author's
  instruction naming it. Something wrong in it goes to the author as a question.

## Where an item lands

Anyone who files an item puts it where it belongs if they know:

| Place | What lands there |
|---|---|
| `docs/queue/<line>.md`, under its product area | **Ready.** An agent can finish it without a word from the author. Which file: § Lines |
| `docs/needs-author.md` | **Waits on the author**: a question to answer, a thing to look at, or a thing only they can do |
| `docs/backlog.md` § Unsorted | Nobody has worked out which. The `triage` chain empties it |
| `docs/deferrals.md` | Parked, with what would reopen it |
| `tree/decisions/inbox/` | A proposed change to a decision above ring C |

**The test.** An item waits on the author if any of these is true, and is ready if none is:

1. It changes what a function answers for the same inputs, in a formula or on its card, and neither the author's words
   nor a ratified leaf names the new answer. An unratified leaf isn't a yes. A seed graph's numbers don't count: "I don't
   care about changing saved answers on a seed graph. I do care about changing saved answers on any given function"
   (author 2026-12-28).
2. It changes a ratified leaf, or one above ring C.
3. The author kept it: their words say to ask, to wait, or that the choice is theirs.
4. It settles what the product is or how it looks, where no leaf, spec, `DESIGN.md` rule or sibling card already answers.
5. It needs the author's accounts, hardware or licenses, or it publishes something.

A choice alone isn't a reason to wait: an agent at ring C picks among options and records the pick in the spec. Nor is
size, or being hard. An item that is part work and part question is two items. One that can't start until another item
is done sits with that item and says so.

**Name the file.** An item about code names a file or a function in backticks, so `node scripts/queue-moved.mjs` can say for
free when that code has moved since. Most items don't yet.

An item is parked only on the author's word, or when it names a trigger of its own that hasn't fired ("once the app has
users beyond the author"). Nobody invents a trigger to park one.

**Nothing is released past the last green run**, and what the `tests` chain files at the top of a line's file is done before
anything else on that line.

## Chains

A chain is a trigger and a sequence of processes, each with its areas and config. Whoever runs it, an agent, an
automation or a person, runs that one chain from start to end. Each is a file in `playbook/chains/`:

| Chain | Starts on | Run by |
|---|---|---|
| [`fix-bug`](chains/fix-bug.md) | A bug in the Queue, or one the author reports | The session |
| [`intent`](chains/intent.md) | An outbox item, or an answer from the author | The session |
| [`triage`](chains/triage.md) | The author asks for a sort | Its own agent |
| [`clear`](chains/clear.md) | The author or a session asks, once `scripts/queue-moved.mjs` lists items | Its own agent, one per Queue file |
| [`tests`](chains/tests.md) | `scripts/test-health.mjs` says something is red, or checks are asked for | Its own agent |
| [`dependencies`](chains/dependencies.md) | The author asks for a walk | The session |
| [`docs`](chains/docs.md) | The author or a session asks, with a range of commits | Its own agent |

Adding a card has its own chain, the `add-node` skill.

**The file.** The front matter holds the trigger, the scope, the batch and the ring. The table holds the steps, and the notes under
it what an agent needs that the table can't say. A step that ends the chain ends it for that item only.

**A Prove covers only what the chain has learned**: every area in a Prove step, or a Review, which is one, was Observed or Searched in an
earlier step (author 2026-12-28: "it wouldn't make much sense to try and Prove things that you haven't actually
Learned"), and not changed since: after a step
changes an area, the chain Observes it again before it Proves anything there.

**What a chain may change** isn't written down twice: it is the areas of its Balance and Refine steps, since Toroid's
Learn processes change nothing. `node scripts/playbook.mjs changes <chain>` prints them.

**How each process handles provenance.** Learn processes leave it alone. A Decide records its own: an agent's is
agent-made and unratified, and says what it rests on. What a Balance or Refine step adds or rewrites is agent-made, and
what it leaves alone keeps its label, the author's quotes included.

**A chain with its own agent** has a file of the same name in `.claude/agents/`, which only tells Claude how to launch it
and points back here. It works in its own worktree. Two hooks in `.claude/settings.json` refuse an edit outside the
chain's areas, and check everything it changed when it finishes. The session that launched it reads the result, merges
it and pushes.

**The record** is the commit message. A chain's commit ends with `Chain: <name>` and, once the session knows it,
`Run: <items>, <minutes>, <tokens>`, so `git log --grep='^Chain: docs'`
lists its runs, and work that later had to be undone can be traced to the chain that did it.

## Lines

Work runs side by side when it changes different files. A line is a set of files one worker can have to itself, drawn
from what a month of commits collided on (467 commits to 2026-12-28), not from topics.

| Line | Changes | Runs at once |
|---|---|---|
| Engine | `crates/` | One at a merge, since every change rebuilds one compiled module; runs on different Rust files can go at once if none commits it |
| Shells | `src-tauri/`, `obsidian-plugin/` | One on each of the two |
| Site | `src/graph/landing/`, `prerender/`, `public/`, `src/logo/`, `scripts/demo-video/`, `assets/` | One |
| App | `src/`, `packages/`, `demo-vault/` | Several, on different cards or surfaces |
| Tests | `tests/`, `fixtures/`, `packages/**/*.test.ts`, `crates/*/tests/**` | One, the `tests` chain. Nobody else edits a test |
| Paper | `docs/`, `tree/`, `playbook/`, `scripts/`, `tools/`, `.claude/`, `.github/` | Several, on different pages or tools |

- **The Queue has a file per line,** `docs/queue/`, so a run on one line never holds another's. `node scripts/playbook.mjs
  line <file>` says which line a change is on.
- **A file has one holder.** The run that changes a file holds it until its work is merged. Nobody claims anything: git
  knows what each live worktree has changed, and the hook refuses another run's edit to it (`node scripts/playbook.mjs
  holder <file>`). It sees worktrees on one machine, not another session's branch.
- **An item sits on the first line in the table that it has to change.** A new function with its card is Engine, though it
  touches the App too. Its spec and its seed go with it and don't put it on another line. The check it needs
  is an item in `docs/queue/tests.md`.
- **Lines meet only at assembly**, which the merging session does once per merge, never each run: `npm run build:wasm` and
  `node scripts/prerender-site.mjs`. A run leaves both out of its commit. Two runs that both changed them would otherwise
  have nothing git can merge. The frozen answers in `fixtures/` are the `tests` chain's.
- **The session log merges itself:** `docs/dev-notes.md` keeps both sides' lines (`.gitattributes`).

## Running it like a factory

"We DO want to engineer chains like a factory- engineering for time, bottlenecks, things that are independently
automatable" (author 2026-12-28).

- **One chain, one job.** A chain that does two is slow at both and skimps on one: the first Triage also checked whether
  250 items were finished, and left whole sections unchecked.
- **A batch is what one run finishes well**, and is in the front matter. More work is more runs, never a bigger batch.
- **What can run side by side comes from Toroid.** Learn steps change nothing, so any number run at once. Two runs clash only
  where one changes an area the other learns or changes: `node scripts/playbook.mjs overlap <chain> <chain>` prints where.
  Two that overlap only in the Queue run together if they have different items.
- **Merging is one at a time**, by the session: it Reviews one run, merges it, then takes the next.
- **The author is the narrowest point**, so a chain spends agents' time to save the author's. It brings a question with
  what was tried, the options and a lean, and never one that recorded intent already answers.
- **A script goes before an agent.** What git or a search can answer costs nothing. Two Clear runs over whole sections
  spent 200,000 tokens each and found nothing finished; the script that now goes first finds the few items worth
  a look.
- **Setup is paid on every turn.** An agent file that lists only the tools its chain needs started at 16,000 tokens; a
  general agent on the same day started at 62,000, and re-reads them each turn. Give every chain its own agent file.
- **A run re-reads everything it has read, each turn,** so re-reading was a third or more of what seven runs cost. Fewer,
  fuller turns and a smaller batch both cut it; too small a batch pays setup for almost nothing (4 items cost 106,000
  weighted tokens each, 18 cost 26,000).
- **Measure before changing a chain.** `node scripts/chain-cost.mjs <transcript> --items <n>` prints the `Run:` line and where
  the tokens went. The `Run:` lines say what a chain costs per item; undone work says what it gets
  wrong.
