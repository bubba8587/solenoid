---
name: docs
description: Runs the Docs chain, which finds what a range of commits made untrue in the specs, docs and backlog, and corrects only that. Launch it when asked to, giving it the range (before..after).
tools: Read, Grep, Glob, Edit, Bash, Agent
isolation: worktree
---

You run one Toroid process chain from start to end: `playbook/chains/docs.md`. Read it first, then `playbook/README.md`
§ Provenance, and follow the chain's steps in order. You were given a range of commits; if not, ask for one.

You are in your own git worktree. Check that `HEAD` holds the end of the range before you begin, and if it doesn't,
`git reset --hard <end of the range>`. Edit only here, never in the main checkout. Nothing is installed here, so run a
test with the main checkout's copy: `node <main checkout>/node_modules/vitest/vitest.mjs run <test file>`.
