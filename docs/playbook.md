# The playbook: how work runs here, by Toroid

[Toroid](https://github.com/bubba8587/toroid) breaks a software project into 13 areas and 11 processes, chained
together per job. This is Solenoid's Playbook, the area Toroid leaves each project to write: which files make up each
area, who made them, what ratifying means, and the chains agents follow. The framework itself (what an area owns, what
each process may do) is in `toroid-rules/framework.json`, a copy of upstream at `845ed8a`. Never edit the copy: a change
goes to the Toroid repo and the file is copied over again. [`dte.md`](dte.md) governs the Decisions area.

`tests/graph/playbook.test.ts` holds this page to the repository: every tracked file has exactly one area, and every
chain uses Toroid's own processes in an order Toroid allows.

## Areas

A folder covers everything in it, `*` stands for any part of one name and `**` for any depth. Where several patterns
match a file, an exact path wins, then a pattern with a `*`, then a folder; the longest wins within each.

| # | Area | Files | Its rules |
|---|---|---|---|
| 1 | Decisions | `tree/decisions/`, `docs/out-of-scope.md` | [`dte.md`](dte.md), `dte-rules/PROTOCOL.md` |
| 2 | Specs | `tree/specs/`, `docs/architecture.md`, `docs/subsystem-invariants.md`, `docs/socket-reference.md`, `docs/node-coverage.md`, `docs/pack-architecture.md` | `tree/specs/floors/spec-prose.md` |
| 3 | UX/User Flow | `src/**/*.tsx`, `src/graph/help/`, `src/graph/landing/`, `src/graph/seedGraphs/`, `src/graph/showcase/`, `demo-vault/` | `DESIGN.md` (§7 for wording), `tree/specs/floors/components.md` |
| 4 | Functional code | `src/`, `crates/`, `src-tauri/`, `obsidian-plugin/`, `packages/` | `tree/specs/floors/engineering.md`, `tree/specs/floors/node-classes.md`, `tree/specs/floors/stores.md` |
| 5 | Tests | `tests/`, `fixtures/`, `**/*.test.*`, `crates/*/tests/**`, `crates/*/benches/**` | `CLAUDE.md` § Testing |
| 6 | Playbook | `CLAUDE.md`, `.claude/`, `.mcp.json`, `docs/playbook.md`, `docs/dte.md`, `docs/README.md`, `docs/agent-coordination.md`, `dte.cfg`, `dte-rules/`, `toroid-rules/` | This page |
| 7 | Audit | `.dtecoverage`, `.dteignore`, `deny.toml`, `docs/settings-audit.md`, `docs/canvas-frame-cost-findings.md`, `.github/workflows/fuzz.yml`, `.github/workflows/rust-supply-chain.yml` | [`dte.md`](dte.md) § Coverage |
| 8 | Dependencies | `package.json`, `package-lock.json`, `**/Cargo.toml`, `**/Cargo.lock`, `.cargo/`, `rust-toolchain.toml`, `crates/vendor/`, `THIRD-PARTY-NOTICES.md`, `public/third-party-licenses-rust.txt`, `docs/knap-upstream.md`, `.github/bleeding-edge/`, `.github/workflows/bleeding-edge.yml` | [`backlog.md`](backlog.md) § Dependencies |
| 9 | Pure Visuals | `DESIGN.md`, `src/**/*.css`, `obsidian-plugin/**/*.css`, `src/logo/`, `public/favicon.svg`, `public/icons/`, `src-tauri/icons/`, `tools/solenoid-theme/` | `DESIGN.md` |
| 10 | Builds and releases | `.github/`, `index.html`, `page.html`, `public/`, `prerender/`, `src/graph/engineWasm/`, `src/graph/release.ts`, `src/graph/whatsNewSlides.ts`, `docs/release-notes*.md`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts`, `vercel.json`, `.gitattributes`, `.gitignore` | `CLAUDE.md` § Branch model |
| 11 | Tools/scripts | `scripts/`, `tools/` | `CLAUDE.md` § Environment |
| 12 | Docs | `docs/`, `README.md`, `PRODUCT.md`, `LICENSE`, `assets/` | `CLAUDE.md` § Doc maintenance |
| 13 | Queue | `docs/backlog.md`, `docs/deferrals.md`, `docs/*-plan.md`, `docs/pack-composite-plans.md`, `docs/p7-walk.md`, `docs/self-hosting.md`, `docs/v2.0/`, `tree/decisions/inbox/`, `tree/decisions/outbox/` | `CLAUDE.md` § Doc maintenance |

**Who decides.** The author ratifies, holds ring A, answers what the backlog lists under "Needs the author's call", and
says when a release goes out. Everything else is the working agent's, at its ring.

**What runs on its own.** Every push runs the `Test` workflow, and the Rust ones when Rust changes. On a schedule, from
`main`: bleeding-edge upgrades daily, deep fuzzing and the Rust supply-chain check on Mondays. No agent runs on a
schedule; every chain below starts when someone starts it.

## Provenance

**Everything here is agent-made and unratified unless this section says otherwise** (the author, 2026-12-28: "everything
in the repo besides a handful of copy strings … and decisions are agent provenance (i monitored and guided)"). The
label holds for whole files and isn't written in them. The author's guidance is not ratification.

| Exception | Provenance |
|---|---|
| `tree/decisions/` | Each leaf's own: `ratified_by` and its History |
| `crates/vendor/` | Outside source, with our changes listed in `crates/vendor/interim/PATCHES.md` |
| `dte-rules/`, `tools/dte.py`, `toroid-rules/` | Copied from the author's own projects, which hold their provenance; never edited here |

- **A few copy strings are the author's own words** and aren't marked. Don't go looking for them. If the author says a
  string is theirs, treat it as human-made from then on.
- **New content carries the label of whoever made it**, so an agent's work needs no label. The author's words kept in a
  doc are quoted and dated ("author 2026-11-04"), which makes the quote human and leaves the text around it agent-made.
- **Text copied from outside** says where it came from. A whole outside file gets a row above.

When recorded intent disagrees, the higher of these wins, and the conflict is reported either way:

1. A ratified leaf.
2. Anything else the author ratified.
3. The author's unratified words, a dated quote included.
4. Unratified leaves, the ring nearest A first, then specs, then `CLAUDE.md` and the skills.
5. Other agent work: code, tests, then docs and the queue.
6. An outside source.

## Ratification

There is one status, ratified, and only the author gives it, by naming the thing: "ratify C24", "ratify the value
semantics spec". Agreeing with a proposal or choosing an option ratifies nothing.

- **A leaf** is ratified as [`dte.md`](dte.md) § Solenoid practice says.
- **Any other file** gets a row in the table above with its path, "Ratified by the author" and the date, in the commit
  that acts on the instruction. No file has one yet.
- **A ratified thing is locked to agents.** Changing its content, moving it or deleting it takes the author's
  instruction naming it. Something wrong in it goes to the author as a question.

## Chains

Each step is a Toroid process over the areas it touches. The Learn processes (Observe, Search, Ponder, Prove) change
nothing. What a step adds or rewrites is agent-made, and what it leaves alone keeps its label. A step that ends the
chain ends it for that item only.

### Fix a bug

**Trigger:** a bug in the Queue, or one the author reports. **Scope:** function side only. **Ring:** C

| Process | Areas | Config |
|---|---|---|
| Search | Queue, Decisions, Specs | The file's row in `docs/README.md`, then the governing leaf, its parents and its spec |
| Observe | Functional code, Tests | Reproduce it: `run-graph` for a value, the `shot-graph` skill for a picture |
| Prove | Functional code, Specs | Say which side is wrong |
| Add | Queue | If the intent is wrong or missing: an inbox item. Ends the chain |
| Add | Queue | If the fix moves an answer a saved graph already gives: what a try showed, under "Needs the author's call". Ends the chain |
| Decide | Functional code | How to fix it, within the governing leaf |
| Add | Tests | The check that would have caught it |
| Fix | Functional code | The intent stays as it is |
| Observe | Tests | The tests around the change pass, then CI runs the rest after the push |
| Prune | Queue | Delete the item's line |

There is no Review step because the frozen answers and the test suite are the standing proof. A change they can't judge,
such as how something looks, goes to the author.

### Settle a question of intent

**Trigger:** an outbox item, or an answer from the author. **Scope:** intent side only. **Ring:** C

| Process | Areas | Config |
|---|---|---|
| Search | Decisions, Specs | `dte.py show` for its parents, `dte.py blast` for everything it touches |
| Decide | Decisions, Specs | Leaf or spec, by `docs/dte.md`. At ring C or deeper, or as the author said |
| Add | Queue | Anything above ring C, or ratified, that the author hasn't ruled on: an inbox item. Ends the chain |
| Add, Revise, Replace | Decisions, Specs | Records who decided |
| Add | Queue | The code work this creates |
| Observe | Audit | `dte.py validate` prints `OK` |
| Prune | Queue | `dte.py outbox --done` |

### Walk the dependencies

**Trigger:** the author asks for a walk. **Scope:** one package at a time. **Ring:** C

| Process | Areas | Config |
|---|---|---|
| Observe | Dependencies | What is newer, and public for at least a week |
| Search | Decisions, Specs, Queue | Any pin or hold on the package, with its reason |
| Ponder, Predict | Dependencies | From the release notes, what could break here |
| Decide | Dependencies | Agent: minors and patches in range |
| Add | Queue | A new major, or a new package that ships in the app: ask the author. Ends the chain |
| Upgrade | Dependencies | The npm lockfile and every Cargo one that has it |
| Observe | Tests | The tests around what uses it |
| Fix | Functional code | Only what the upgrade broke |
| Revert | Dependencies | If the fix would change how the app behaves |
| Revise | Queue | The walk's date, what was taken and what was held, and why |

Adding a card has its own chain, the `add-node` skill.
