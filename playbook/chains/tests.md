---
trigger: asked for from chat, once `node scripts/test-health.mjs` says something is red, or `docs/queue/tests.md` has filled up
scope: the tests and what they say, never the code they judge
batch: every merge since the last green run, and up to 10 items of `docs/queue/tests.md`
ring: C
---

# Keep the tests true

| Process | Areas | Config |
|---|---|---|
| Observe | Tests | `node scripts/test-health.mjs`: what is red, since when, which commits. All green and an empty `docs/queue/tests.md`: end of chain |
| Search | Decisions, Specs, Queue, Playbook | What each failing test holds the code to: the leaf or spec it cites, ranked by `playbook/README.md` § Provenance. Whether the Queue has the failure already |
| Observe | Tests, Functional code, UX/User Flow | Each failing test run alone, then `--bisect` for the commit that broke it |
| Prove | Tests, Functional code, UX/User Flow, Specs | Which side is wrong: the code, the test, or neither (it leans on another test, or on chance) |
| Add | Queue | The code is wrong: an item at the top of the file of its line, with the commit, the test and how to see it. Ends the chain for that item |
| Add | Queue | It can't be told which side is wrong, or a function's answer moved with no yes from the author: `docs/needs-author.md`. Ends the chain for that item |
| Decide | Tests | Agent: how a test that is wrong should read, and what check an item in `docs/queue/tests.md` needs |
| Add, Revise, Prune | Tests | The checks asked for; the tests Proven wrong; the frozen answers Proven moved on purpose |
| Prune | Queue | The items of `docs/queue/tests.md` that now have their check |
| Observe | Tests | Each new or changed test passes, and fails with the thing it guards broken; then the whole suite once |
| Review | Tests, Specs | By the session that launched the chain: no test holds the code to less than it did, unless a spec or the author says so |

- **Nobody grades their own work.** A frontline agent never edits a test or refreezes an answer, so a test that changes was
  judged by someone who didn't write the code. This chain never edits the code, so it can't make a test pass that way.
- **Never weaken a test to get green.** No skipping, no wider tolerance, no smaller sample. A test is wrong only when
  something of a higher rank than the test says so.
- **A frozen answer** (`fixtures/`) is refrozen only when a commit or an item says it moved on purpose, and for a function's
  answer only with the author's words or a ratified leaf. How: `CLAUDE.md` § Testing.
- **The culprit can be older than the last green run.** A test that leans on another passes until the order changes. If it
  fails alone at the last green commit too, bisect from further back.
- **Tests inside a Rust source file** (`#[cfg(test)]`) are code by the area map. A wrong one is an item on Engine.
- **Commit**, and don't push. Report what was red and whose it was, the items filed, and each test changed with what says it
  was wrong.
