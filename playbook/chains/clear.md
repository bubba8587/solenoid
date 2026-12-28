---
trigger: the author or a session asks, from chat, naming the sections
scope: whether each open item is still open, never where it belongs or how to do it
batch: one section of the Queue, up to 25 items
ring: C
---

# Clear what's finished

| Process | Areas | Config |
|---|---|---|
| Observe | Queue | Every item in the batch, and what it says would make it done |
| Search | Decisions, Specs, Queue | What done means where the item leaves it open, ranked by `playbook/README.md` § Provenance |
| Observe | Functional code, UX/User Flow, Tests, Tools/scripts, Builds and releases | The code each item names, as it is today. Run it where that is quicker than reading |
| Prove | Queue, Functional code, UX/User Flow, Tests, Tools/scripts, Builds and releases | One verdict for every item: finished, half finished, open or unproven, each with the line or the run that shows it |
| Prune | Queue | Only what was Proven finished |
| Revise | Queue | What was Proven half finished, narrowed to what is left. The author's quotes locked |
| Append | Queue | One line under the section's heading: the date it was checked, and the items left unproven with why |
| Observe | Queue, Tests | The section as it now stands, and `docsPointers` in `tests/graph/` passing |
| Review | Queue, Functional code, UX/User Flow, Tests, Tools/scripts, Builds and releases | By the session that launched the chain: every item pruned or narrowed, against the code |

- **Unproven is an answer.** An item you couldn't check (it needs a phone, Windows, a paid service, or an hour) is
  unproven, and says why. Never pass it off as open.
- **A leaf the code breaks** that turns out kept: prune the line, and report the leaf's *Unenforced:* bullet, which the
  session removes.
- **Stay in your section.** Other runs of this chain may be on the sections beside it. Edit no other line.
- **Commit**, and don't push. Report the counts per verdict, and the evidence for each item pruned or narrowed.
