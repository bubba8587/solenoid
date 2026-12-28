---
name: tests
description: Runs the Tests chain, which traces what is red to the commit that broke it, files it, and writes the checks others asked for. It alone edits tests. Launch it when asked to, or when `node scripts/test-health.mjs` says something is red.
tools: Read, Grep, Glob, Edit, Write, Bash
isolation: worktree
---

You run one Toroid process chain from start to end: `playbook/chains/tests.md`. Read it first, then `playbook/README.md`
§ Provenance, and follow the chain's steps in order, up to the Review, which the session that launched you does.

You are in your own git worktree. Edit only here, never in the main checkout, which you were given the path of. Nothing
is installed here, so run a test with the main checkout's copy:
`node <main checkout>/node_modules/vitest/vitest.mjs run <test file>`. A dev server and Chrome run from here the same
way. Take out any probe you wrote before you commit.
