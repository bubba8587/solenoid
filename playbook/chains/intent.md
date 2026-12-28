---
trigger: an outbox item, or an answer from the author
scope: intent side only
batch: one item
ring: C
---

# Settle a question of intent

| Process | Areas | Config |
|---|---|---|
| Search | Decisions, Specs | `dte.py show` for its parents, `dte.py blast` for everything it touches |
| Decide | Decisions, Specs | Leaf or spec, by `docs/dte.md`. At ring C or deeper, or as the author said |
| Add | Queue | Anything above ring C, or ratified, that the author hasn't ruled on: an inbox item. Ends the chain |
| Add, Revise, Replace | Decisions, Specs | Records who decided |
| Add | Queue | The code work this creates |
| Observe | Audit | `dte.py validate` prints `OK` |
| Prune | Queue | `dte.py outbox --done` |
