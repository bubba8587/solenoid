---
trigger: the author asks for a sort, or Unsorted has filled up
scope: where each open item sits, never the work in it
ring: C
---

# Sort the Queue

| Process | Areas | Config |
|---|---|---|
| Observe | Queue | Every item to sort, read whole: `docs/backlog.md` § Unsorted, or the sections you were given |
| Search | Decisions, Specs, Playbook, Queue | What already answers it: a leaf, a spec, the author's dated words, Excel's recorded answers |
| Prove | Queue, Functional code | Only where the place turns on a fact: is it still open, and does the rule you found settle it? |
| Prune | Queue | An item the code has finished, with the line that shows it |
| Split | Queue | An item that is part work and part question becomes two, each pointing at the other |
| Triage | Queue | By the test in `playbook/README.md` § Where an item lands |
| Move | Queue | To its place, under the heading of its area, whole |
| Revise | Queue | What waits on the author opens with the question, then the options and a lean if the item holds them |
| Review | Queue | By the session that launched the chain: nothing lost, and a sample of each place read against the test |

- **Sort, don't solve.** Fix nothing, and never answer the author's question for them. An item you could settle by the
  test stays an item: it moves to the ready list with what settles it.
- **Doubt goes to the author's list, and says what the doubt is.** A wrong "ready" gets built; a wrong question costs a
  sentence.
- **Keep every fact.** An item moves with its dates, quotes, links and evidence as written. Move lines with a script, so
  nothing is retyped, and count them before and after.
- **A leaf the code breaks** keeps its line in `docs/backlog.md` § Leaves the code breaks, because the leaf points there.
  If a question holds it up, the question goes to the author's list and the line says so.
- **Finish** by running `docsPointers` in `tests/graph/`, then commit with `Chain: triage` as a trailer. Don't push.
  Report the counts per place, what you pruned and why, and the items you were least sure of.
