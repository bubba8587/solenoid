---
trigger: the author asks for a sort, from chat
scope: where each open item sits, never the work in it or whether it's done
batch: § Unsorted, or up to 50 items
ring: C
---

# Sort the Queue

| Process | Areas | Config |
|---|---|---|
| Observe | Queue | Every item in the batch, read whole |
| Search | Playbook, Decisions, Specs, Tests, Docs, Queue | The landing test, and whatever recorded intent answers an item, each with its rank from `playbook/README.md` § Provenance. Report conflicts |
| Triage | Queue | Agent, ring C. One place for each part of an item, by the test in `playbook/README.md` § Where an item lands |
| Split | Queue | An item whose parts got different places becomes one item per place, each pointing at the other |
| Move | Queue | To its place, whole, under the heading of its product area. A ready item goes to the file of its line (`playbook/README.md` § Lines) |
| Append | Queue | Existing words locked. For the author: the question, above the item. For the rest: a note only where a leaf, a spec or the author's words settled it, naming that thing and its rank |
| Add | Queue | Anything wrong met on the way: a new item in § Unsorted |
| Observe | Queue, Tests | The Queue as it now stands: items counted against the count before, and `docsPointers` in `tests/graph/` passing |
| Review | Queue, Playbook | By the session that launched the chain. Every item is accounted for, and every item that stopped waiting on the author is read against the test |

- **An unratified leaf is an agent's intent, never the author's yes.** It can tell you how to do the work. It can't
  release an item that changes what a function answers: that takes a ratified leaf that names the answer, or the
  author's own words. An item that only moves a seed graph's numbers never waits. Check `ratified_by` in the leaf; don't
  infer it.
- **"The author's call" in an item may be an agent's phrase.** A dated quote is the author's. Without one, the other lines
  of the test decide.
- **Sort, don't solve.** Fix nothing, and never answer the author's question. Add a lean only if the item holds one.
- **Don't check whether an item is finished.** That is the `clear` chain. If you happen to see that one is, say so in the
  report.
- **Doubt goes to the author's list, and says what the doubt is.** A wrong "ready" gets built; a wrong question costs a
  sentence.
- **Move lines with a script**, so nothing is retyped.
- **A leaf the code breaks** keeps its line in `docs/backlog.md` § Leaves the code breaks, because the leaf points there.
  If a question holds it up, the question goes to the author's list and the line says so.
- **Commit**, and don't push. Where an item sits is the record of its Decide, so an item nothing special settled gets no
  note. Report the counts per place, every item that stopped waiting on the author with what settled it, and what you were
  least sure of.
