---
trigger: a bug in the Queue, or one the author reports
scope: function side only
ring: C
---

# Fix a bug

| Process | Areas | Config |
|---|---|---|
| Search | Queue, Decisions, Specs | The file's row in `docs/README.md`, then the governing leaf, its parents and its spec |
| Observe | Functional code, UX/User Flow, Tests | Reproduce it: `run-graph` for a value, the `shot-graph` skill for a picture |
| Prove | Functional code, UX/User Flow, Specs | Say which side is wrong |
| Add | Queue | If the intent is wrong or missing: an inbox item. Ends the chain |
| Add | Queue | If the fix moves an answer a saved graph already gives: what a try showed, under "Needs the author's call". Ends the chain |
| Decide | Functional code, UX/User Flow | How to fix it, within the governing leaf |
| Add | Tests | The check that would have caught it |
| Fix | Functional code, UX/User Flow | The intent stays as it is |
| Observe | Tests | The tests around the change pass, then CI runs the rest after the push |
| Prune | Queue | Delete the item's line |

There is no Review step because the frozen answers and the test suite are the standing proof. A change they can't judge,
such as how something looks, goes to the author.
