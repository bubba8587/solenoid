---
trigger: asked for from chat, with a range of commits
scope: what the pushed commits made untrue, and nothing else
batch: one range of commits, a day of work at most
ring: C
---

# Keep the docs true

| Process | Areas | Config |
|---|---|---|
| Observe | Functional code, UX/User Flow, Tests | The pushed range: what a user, a formula or another module would now see differently |
| Search | Decisions, Specs, Docs, Queue, Playbook | Every place that describes what changed: `docs/README.md` routes a file to its spec; grep the card, setting and function names. Each with its rank from `playbook/README.md` § Provenance |
| Prove | Specs, Docs, Queue | Which statements are now false, or finished, with the code line that shows it. None: end of chain |
| Add | Queue | What this chain can't settle, as an item saying both sides, placed by `playbook/README.md` § Where an item lands: code that breaks a decision or a rule a spec states on purpose, a new rule older code doesn't keep, wrong wording in the app or in a code comment. Ends the chain for that item |
| Decide | Specs, Docs, Queue | The smallest edit that makes each false statement true |
| Revise, Prune | Specs, Docs, Queue | Correct the statement; delete a backlog line the code has finished |
| Observe | Specs, Docs, Queue, Tests | The changed pages as they now stand, with `docsPointers`, `specDiagrams` and `rules` in `tests/graph/` passing |
| Review | Specs, Docs, Queue | By the session that launched the chain, before it merges, against the code and not your reasons |

- **Read the range by path**, leaving out merges and what is generated (`src/graph/engineWasm/`, `fixtures/`,
  `src/graph/seedGraphs/`, `prerender/`). Read each spec it touched whole: a commit often updates one section and
  contradicts another.
- **A false statement, or no edit.** Wording, order and style are not this chain's. A change no doc mentions needs a
  sentence only where a list or table reads as complete. A false statement older than the range, met on the way, is
  corrected if you can show the code line.
- **Code is not automatically right.** Before making a spec match the code, ask whether the spec's sentence is a rule. If
  the pushed commit set out to change that rule, its message says so. If it doesn't, that is the Add step.
- **The Queue's lines.** A line half finished is narrowed to what is left. One in `docs/needs-author.md` goes only if
  the code settled it. A plan's box is ticked only when what it says is built and a test covers it.
- **Never touch** a ratified leaf, a dated quote of the author's, `docs/archive/`, or another session's digest in
  `docs/dev-notes.md`. Decisions are for the `intent` chain: a leaf that looks wrong goes to the Queue.
- **The Review** asks of each changed sentence: is the new one true, and does it still say every rule, number and
  exception the old one did? It puts back what was lost.
- **Commit**, and don't push. Report, in a few lines: what was false and is now true, what went to the Queue, and what you
  checked and left alone. If nothing was false, say so and commit nothing.
