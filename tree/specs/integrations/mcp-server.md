---
aliases: ["MCP server"]
tags: [spec, integrations]
---
<!-- [[B13]] aiInScope, [[B18]] safeToShare, [[B7]] preAlphaBreakFreely -->

# Spec: MCP server

Serves [[B13]] aiInScope. The MCP server gives an AI app that has no shell, such as Claude Desktop, the headless `solenoid` command as tools: look up cards, check a graph, run it, answer a formula, and save a graph as a file the app opens. It works on text and files; it doesn't reach a document open in the app.

- **Files:** `scripts/mcp.ts` is the server; `scripts/cli.ts` starts it as `solenoid mcp`; `scripts/run-graph.ts`, `scripts/validate-graph.ts` and `scripts/ai-grounding.ts` do the work.
- **Starting it:** `npm run build:cli`, then `node dist-cli/solenoid.mjs mcp [--graphs <folder>] [--vault <folder>] [--data <folder>]`. A blank folder counts as none, `~` is the home folder, and a graphs folder that doesn't exist is made. Node without `--permission` is refused at the start. The server speaks over standard input and output and opens no port.
- **Protocol:** the 2026-07-28 revision, which Claude Code speaks, and 2025-11-25, the one the Claude desktop app opens with. A client that asks for an older one is offered 2025-11-25. The older entry in `PROTOCOLS` (`scripts/mcp.ts`) goes once the desktop app speaks 2026-07-28 ([[B7]] preAlphaBreakFreely). The revision decides only how the two sides greet each other; what a run can reach is the same on both.

## The tools

| Tool | What it does |
|---|---|
| `read_guide` | The text form's grammar and the socket types |
| `find_cards`, `read_cards` | Cards by what they do, and a card's full entry |
| `check_graph` | The strict validator's issues, with nothing run |
| `run_graph` | The answers of a graph, with `set` typing into input cards and `out` naming the cards to return |
| `calculate` | One formula's answer |
| `list_graphs`, `read_graph`, `save_graph`, `edit_graph`, `undo_edits` | The graphs folder; these five exist only when `--graphs` names one |

- **An answer over 60,000 characters is refused, never cut,** because a cut table reads as a whole one.
- **Cards with no answer are named.** A held card, or one whose data didn't load, prints `null`, which reads as an empty value. `run_graph` names those cards in a note of their own ahead of the answers, and `solenoid run` prints the same note on stderr.
- **`save_graph` never replaces a file.** `edit_graph` is the one way to change a saved graph.

## Editing a saved graph

`edit_graph` takes whole card lines to change or add, and names of cards to remove. Every other card, the layout and the rest of the sidecar stay as they are. The desktop app watches the file of its open document, so the change shows on the canvas within about two seconds as one undo step ([[workspace-tree#A file changed outside the app]], [[canvas-interactions#Undo history]]).

- **The person's changes win.** The server keeps each graph as the model last read it and compares it with the file card by card before it writes. A person's change to other cards is kept beside the edit. When the person changed or removed a card the edit names, nothing is saved, and the model is told what the person did and not to put a removed card back. Where a card sits and its measured size count as no change.
- **No lock.** The file is compared again just before it is replaced; a save that landed meanwhile sends the edit back to the start, three times at most. The few milliseconds left are covered by the app's undo step. A lock would hold the person up, and would stay behind if either side stopped.
- **Unsaved edits in the app** are the app's to protect: it asks which version to keep before it writes or takes a file changed on both sides.
- **One previous copy per graph,** in `.previous` inside the graphs folder: the graph as the person last had it, before the model's run of edits. The model's further edits don't replace it. `undo_edits` swaps the copy with the file, and refuses when the file isn't as the server's last edit left it.
- **An added card** goes right of the cards that feed it, else left of those it feeds, else under everything, moved down until it covers no other card.
- The replacement is written beside the file and renamed over it, so no reader finds half a graph.

## What a run can reach

Each tool that works on a graph or a card starts one `solenoid` command as a separate process. A run therefore leaves nothing behind for the next one, and it can be locked down without locking the server.

- **Files:** Node's permission model (`--permission`) refuses every write, every child process, and every read outside the command's own folder, the run's temporary folder, and the `--vault` and `--data` folders. The person who installs the server chooses those folders; no tool can change them.
- **Scripts:** Script cards never run. Node has no browser worker, so a script here would run with the process's own reach ([[script-sandbox]]).
- **Network:** `--untrusted` marks the graph as someone else's whatever its own `meta` claims, so every network card waits, and it removes `fetch` from the process. Node 22 and 24 have no permission of their own for the network, so this one rests on Solenoid's code.
- **Environment:** a run gets none of the server's environment variables, where keys often sit.
- **Limits:** 60 seconds, 2 GB of JavaScript heap, four runs at once, and 5 million characters of graph. The engine's WebAssembly memory is outside the heap limit.
- **The graphs folder** is read and written by the server itself, never by a run. A path that leaves the folder, through `..`, an absolute path or a link, is refused.
- **A saved graph opens as someone else's document,** so its scripts and network ask in the app ([[B18]] safeToShare).

What the lockdown doesn't cover: everything in a `--vault` or `--data` folder can be sent to the AI app, and a note in it can hold text written to steer the model. The server's instructions tell the model that such text is data, which is advice and not a barrier.

## The Claude plugin

`npm run claude-plugin:build` makes `dist-claude-plugin/solenoid.plugin`, a zip of the built server and a skill that teaches the loop. A person adds it with Upload a plugin. Its source is `scripts/claude-plugin/`; the build stamps a version into the manifest, the release's when `desktop-build.yml` runs it and the app's otherwise. Every release and preview carries the file as `solenoid-<version>-claude.plugin`.

- **Where it runs:** Claude Code, and the Claude desktop app when the session runs on the person's computer. Anthropic is merging Chat and Cowork into one interface; an account still on the separate Chat ignores a plugin's local server there. The computer needs Node, because the plugin starts `node`.
- **It has no settings.** The desktop app never starts a plugin's local server that uses `userConfig` (its reason code reads "user config unsupported"), so `.mcp.json` names nothing but `${CLAUDE_PLUGIN_ROOT}`.
- **Its graphs folder is `~/Documents/Solenoid/Claude`,** a folder of its own inside the app's usual Documents folder, so the person's other documents aren't readable.
- **It reaches no vault and no data folder.** Those need `--vault` and `--data`, which only a server set up by hand can pass.
- **`scripts/claude-plugin-smoke.mjs`** starts the server from `.mcp.json` as the desktop app does and saves, reads and runs a graph, once over each protocol revision. `desktop-build.yml` runs it on Linux and Windows before a release publishes.
