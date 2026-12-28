---
trigger: the author asks for a walk
scope: one package at a time
batch: one package
ring: C
---

# Walk the dependencies

| Process | Areas | Config |
|---|---|---|
| Observe | Dependencies | What is newer, and public for at least a week |
| Search | Decisions, Specs, Queue | Any pin or hold on the package, with its reason |
| Ponder, Predict | Dependencies | From the release notes, what could break here |
| Decide | Dependencies | Agent: minors and patches in range |
| Add | Queue | A new major, or a new package that ships in the app: `docs/needs-author.md`. Ends the chain |
| Upgrade | Dependencies | The npm lockfile and every Cargo one that has it |
| Observe | Functional code | It installs, compiles and starts. The `tests` chain covers the rest, so take one package to a merge |
| Fix | Functional code | Only what the upgrade broke |
| Revert | Dependencies | If the fix would change how the app behaves |
| Revise | Queue | The walk's date, what was taken and what was held, and why |
