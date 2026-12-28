---
trigger: a bug in the Queue, or one the author reports
scope: function side only
batch: one bug
ring: C
---

# Fix a bug

| Process | Areas | Config |
|---|---|---|
| Search | Queue, Decisions, Specs | The file's row in `docs/README.md`, then the governing leaf, its parents and its spec |
| Observe | Functional code, UX/User Flow, Tests | Reproduce it: `run-graph` for a value, the `shot-graph` skill for a picture |
| Prove | Functional code, UX/User Flow, Specs | Say which side is wrong |
| Add | Queue | If the intent is wrong or missing: an inbox item. Ends the chain |
| Add | Queue | If the fix changes what a function answers for the same inputs: what a try showed, in `docs/needs-author.md`. Ends the chain |
| Decide | Functional code, UX/User Flow | How to fix it, within the governing leaf |
| Add | Queue | The check that would have caught it, as an item in `docs/queue/tests.md` |
| Fix | Functional code, UX/User Flow | The intent stays as it is |
| Observe | Functional code, UX/User Flow | It compiles (`npx tsrs`, `scripts/check-rust.sh`), and what showed the bug no longer does |
| Prune | Queue | Delete the item's line |

There is no Review step because the test suite is the standing proof, and the `tests` chain, not this one, reads it. A change they can't judge,
such as how something looks, goes to the author.
