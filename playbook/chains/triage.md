---
trigger: the author asks for a sort, from chat
scope: where each open item sits, never the work in it
ring: C
---

# Sort the Queue

| Process | Areas | Config |
|---|---|---|
| Observe | Queue | Every item to sort, read whole: `docs/backlog.md` § Unsorted, or the sections given |
| Observe | Functional code, UX/User Flow | Whether the code already does what an item asks |
| Search | Playbook, Decisions, Specs, Tests, Docs, Queue | The landing test, and whatever recorded intent answers an item, each with its rank from `playbook/README.md` § Provenance. Report conflicts |
| Prove | Queue, Functional code, UX/User Flow | Which items are finished, with the code line that shows it |
| Prune | Queue | Only what was Proven finished |
| Triage | Queue | Agent, ring C. One place for each part of an item, by the test in `playbook/README.md` § Where an item lands |
| Split | Queue | An item whose parts got different places becomes one item per place, each pointing at the other |
| Move | Queue | To its place, whole, under the heading of its area |
| Append | Queue | Existing words locked. For the author: the question, above the item. For an item that had been waiting: what settled it, that thing's rank, and `Chain: triage` with the date |
| Add | Queue | Anything wrong met on the way: a new item in § Unsorted |
| Observe | Tests | `docsPointers` in `tests/graph/` passes |
| Review | Queue, Playbook | By the session that launched the chain. Every item is accounted for, and every item that stopped waiting on the author is read against the test |

- **An unratified leaf is an agent's intent, never the author's yes.** It can tell you how to do the work. It can't
  release an item that changes what a function answers: that takes a ratified leaf that names the answer, or the
  author's own words. An item that only moves a seed graph's numbers never waits. Check `ratified_by` in the leaf; don't infer it.
- **"The author's call" in an item may be an agent's phrase.** A dated quote is the author's. Without one, the other lines
  of the test decide.
- **Sort, don't solve.** Fix nothing, and never answer the author's question. Add a lean only if the item holds one.
- **Doubt goes to the author's list, and says what the doubt is.** A wrong "ready" gets built; a wrong question costs a
  sentence.
- **Move lines with a script**, so nothing is retyped, and count items before and after.
- **A leaf the code breaks** keeps its line in `docs/backlog.md` § Leaves the code breaks, because the leaf points there.
  If a question holds it up, the question goes to the author's list and the line says so.
- **Commit** with `Chain: triage` as a trailer. Don't push. Report the counts per place, what was pruned and why, every
  item that stopped waiting on the author, and what you were least sure of.
