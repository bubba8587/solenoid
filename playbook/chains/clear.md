---
trigger: the author or a session asks, from chat, once `node scripts/queue-moved.mjs` has listed items
scope: whether each open item is still open, never where it belongs or how to do it
batch: up to 25 of the items it lists, from one Queue file
ring: C
---

# Clear what's finished

| Process | Areas | Config |
|---|---|---|
| Observe | Queue | Every item in the batch, and what it says would make it done |
| Search | Decisions, Specs, Docs, Queue | Whether anything recorded declines the item, and what done means where the item leaves it open, ranked by `playbook/README.md` § Provenance |
| Observe | Functional code, UX/User Flow, Tests, Tools/scripts, Builds and releases | The code each item names, as it is today, starting from the commits the script listed |
| Prove | Queue, Functional code, UX/User Flow, Tests, Tools/scripts, Builds and releases | One verdict for every item: finished, half finished, open, declined or unproven. One line of code is enough for open; finished takes the line and, where it can be run, a run |
| Prune | Queue | Only what was Proven finished |
| Revise | Queue | What was Proven half finished, narrowed to what is left; a detail Proven wrong, corrected. The author's quotes locked |
| Append | Queue | One line under the section's heading, `Checked against the code <date>`, naming the items checked and any left unproven |
| Add | Queue | A bug met on the way: a new item in the file you hold |
| Observe | Queue, Tests | The section as it now stands, and `docsPointers` in `tests/graph/` passing |
| Review | Queue, Functional code, UX/User Flow, Tests, Tools/scripts, Builds and releases | By the session that launched the chain: every item pruned or narrowed, against the code |

- **Unproven is an answer.** An item you couldn't check (it needs a phone, Windows, a paid service, or an hour) is
  unproven, and says why. Never pass it off as open.
- **Declined** means a spec or a ruling says no to what the item asks. With a ratified leaf or the author's quote it is
  pruned; on an agent's word alone it stays, and goes in the report.
- **A doc that says something was done** is not proof that it was.
- **A leaf the code breaks** that turns out kept: prune the line, and report the leaf's *Unenforced:* bullet, which the
  session removes.
- **Hold one Queue file.** Other runs of this chain have the others.
- **Commit**, and don't push. Report the counts per verdict, and the evidence for each item pruned or narrowed.
