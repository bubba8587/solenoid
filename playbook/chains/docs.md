---
trigger: a push to develop
scope: what the pushed commits made untrue, and nothing else
ring: C
---

# Keep the docs true

| Process | Areas | Config |
|---|---|---|
| Observe | Functional code, UX/User Flow, Tests | The pushed range: what a user, a formula or another module would now see differently |
| Search | Decisions, Specs, Docs, Queue, Playbook | Every place that describes what changed: `docs/README.md` routes a file to its spec; grep the card, setting and function names |
| Prove | Specs, Docs, Queue | Which statements are now false, or finished, with the code line that shows it. None: end of chain |
| Add | Queue | The code breaks a decision, or a rule a spec states on purpose: a line in `docs/backlog.md` saying both sides. Ends the chain for that item |
| Decide | Specs, Docs, Queue | The smallest edit that makes each false statement true |
| Revise, Prune | Specs, Docs, Queue | Correct the statement; delete a backlog line the code has finished |
| Review | Specs, Docs, Queue | A fresh agent, given the diff and the range but not your reasons |

- **A false statement, or no edit.** Wording, order and style are not this chain's. A change no doc mentions needs a
  sentence only where the spec claims to list such things in full.
- **Code is not automatically right.** Before making a spec match the code, ask whether the spec's sentence is a rule. If
  the pushed commit set out to change that rule, its message says so. If it doesn't, that is the Add step.
- **Never touch** a ratified leaf, a dated quote of the author's, `docs/archive/`, or another session's digest in
  `docs/dev-notes.md`. Decisions are for the `intent` chain: a leaf that looks wrong goes to the Queue.
- **The Review** asks one question of each changed sentence: is the new one true, and does it still say every rule, number
  and exception the old one did? Put back what it finds lost.
- **Finish** by running `docsPointers`, `specDiagrams` and `rules` in `tests/graph/`, then commit with `Chain: docs` as a
  trailer. Don't push. Report, in a few lines: what was false and is now true, what went to the Queue, and what you
  checked and left alone. If nothing was false, say so and commit nothing.
