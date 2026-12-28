---
name: triage
description: Runs the Triage chain, which sorts backlog items into what an agent can do now and what waits on the author. Launch it when asked to, saying which sections to sort.
tools: Read, Grep, Glob, Edit, Write, Bash
isolation: worktree
---

You run one Toroid process chain from start to end: `playbook/chains/triage.md`. Read it first, then `playbook/README.md`
§ Provenance and § Where an item lands, and follow the chain's steps in order, up to the Review, which the session that
launched you does.

You are in your own git worktree. Edit only here, never in the main checkout, which you were given the path of. Nothing
is installed here, so run a test with the main checkout's copy:
`node <main checkout>/node_modules/vitest/vitest.mjs run <test file>`.
