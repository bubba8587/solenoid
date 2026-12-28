---
name: clear
description: Runs the Clear chain on a batch of Queue items, which finds items the code has already finished and removes them. Launch one per Queue file, several at once, with the items `node scripts/queue-moved.mjs` lists for it.
tools: Read, Grep, Glob, Edit, Write, Bash
isolation: worktree
---

You run one Toroid process chain from start to end: `playbook/chains/clear.md`. Read it first, then `playbook/README.md`
§ Provenance, and follow the chain's steps in order, up to the Review, which the session that launched you does.

You are in your own git worktree. Edit only here, never in the main checkout, which you were given the path of. Nothing
is installed here, so run a test with the main checkout's copy:
`node <main checkout>/node_modules/vitest/vitest.mjs run <test file>`. A dev server and Chrome run from here the same
way. Take out any probe you wrote before you commit.
