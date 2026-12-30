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
| `run_graph` | The answers of a graph, given as text or as a saved `file` (with `cards` to run along with it and saved nowhere), with `set` typing into input cards and `out` naming the cards to return |
| `calculate` | One formula's answer |
| `list_graphs`, `read_graph`, `save_graph`, `edit_graph`, `undo_edits` | The graphs folder; these five exist only when `--graphs` names one |

- **An answer over 60,000 characters says it is cut.** `run_graph` then gives every table as its size and first rows under a line that says so; a named card that is itself too long is refused, because a cut table reads as a whole one.
- **Cards with no answer are named.** A held card, or one whose data didn't load, prints `null`, which reads as an empty value. `run_graph` names those cards in a note of their own ahead of the answers, and `solenoid run` prints the same note on stderr.
- **Solenoid's functions are the model's own tools.** The server's instructions and the plugin's skill tell the model to look up, count, total and calculate by running cards, never by reading values, and `run_graph` takes the cards that answer a question about a saved graph without saving them.
- **A graph is named as a person says it,** with or without its folder and `.json`, whatever the case. A name that fits none, or several, is answered with the list.
- **Refusing is for harm only.** A tool refuses when going on would lose the person's work, answer a wrong number without a word, or leave the folders it is allowed. Anything else it does in the way that was plainly meant, and says what it did. A refusal goes to the model, never to the person, and says what would work.
- **`save_graph` never replaces a file.** A taken name gets a number. `edit_graph` is the one way to change a saved graph.

## Reading a saved graph

- **The text is the graph.** It never means anything the card wouldn't: a setting left out is the card's own default, in the app, the engine and the text alike, and no rule applies to the text alone. What a card does (its operation, a filter's tests) is said even at its default.
- **Only what was chosen.** `read_graph` leaves out the layout, the sizes cards were measured at, and every setting that repeats the card's default (`shortCard`, `graphDefaults.ts`), which is half to two thirds of a small graph. A card whose short form wouldn't build the same card again is given whole, so the text runs to the same answers as the save.
- **Long tables are cut, and say so.** A setting over 3,000 characters is given as what it holds: a table's row count, its columns with their types and first values. The limit drops to 600 and then 150 until the graph reads in 50,000 characters, so a graph of any size can be read and edited. Every cut value opens with the same mark (`CUT`), and a card or graph sent back holding one is refused, since saving it would lose the rest. `read_graph` with `cards` gives the named cards whole.
- **What is open.** `list_graphs` names the graph open in Solenoid and the cards selected in it, and `read_graph` with no file reads that one, so "this graph" and "this card" mean something. The app writes them to `_solenoid/open.json` inside the graphs folder (`agentFolder.ts`) when they change and every 30 seconds; the server takes an older word than 75 seconds as the app closed. Of a document kept anywhere else the file says only that it isn't in the folder. The app looks for the folder at `Solenoid/Claude` in the Documents folder, and in `Documents` under the home folder, which differ when Documents is synced.
- **`_solenoid`** is made by the server at its start and holds that file and the previous copies. `list_graphs` passes over it.

## Editing a saved graph

`edit_graph` takes settings to change on cards already there (`change`, in the text form's own spelling, a cable as `"a<-"`), whole card lines to add or replace (`cards`), rows to add, set or take out of a Frame Input's own table (`rows`, a row named by what its cells hold or by its number, checked against the columns and their types), and names of cards to take out (`remove`). Every other card, the layout and the side tables stay as they are. `solenoid edit` (`scripts/edit-graph.ts`) checks, merges, places and runs the edit in one process, and the server saves what it answers.

- **One call can edit and ask.** `ask` takes card lines to run on the graph as edited, answered and saved nowhere. Of a chain of cards the last answers.
- **It answers with what moved.** The graph is run before and after, and every answer that differs is told, new errors first, long tables by their size and first rows. The model checks its own work without another call.
- **The person's changes win.** The server keeps each graph as the model last read it; one it never read is edited as it stands. What the person changed since is merged with the edit ([[workspace-tree#Changes on both sides]]) and told. Where both set one thing the person's stands, the rest of the edit goes in, and the answer says what was left out. When the person removed a card the edit changes or builds on, nothing is saved: an edit wired to a card that is gone would answer from an empty input.
- **No lock.** The file is compared again just before it is replaced; a save that landed meanwhile sends the edit back to the start, three times at most. The few milliseconds left are covered by the app's undo step. A lock would hold the person up, and would stay behind if either side stopped.
- **On screen within a second.** The app looks at the open document's file every 750 ms and takes a change as one undo step ([[canvas-interactions#Undo history]]).
- **One previous copy per graph,** in `_solenoid/previous`: the graph as the person last had it, before the model's run of edits in that session. The model's further edits don't replace it. `_solenoid/edited` holds the graph as the last edit left it. `undo_edits` takes the edits back out by merging the two with the file as it is, so what the person changed since stays; called again it brings the edits back.
- **Added cards land as a block.** Those cabled to each other are laid out in columns along their cables, and the block goes to the first free place right of the card that feeds it most, past that card's group (`freeSpotRightOf`, as Record Cards uses); else left of what it feeds; else under everything (`placeAdded`).
- The replacement is written beside the file and renamed over it, so no reader finds half a graph. Windows refuses the rename while another program has the file open, as the app does for a moment on each look, so it is tried for a second and then written in place (`writeTextFilePath`, as the app writes its own).

## Trying it whole

`scripts/agent-edit-rig.mjs` runs the desktop app and the server on one graph file on Linux, a person's side and an AI app's side, and checks every promise above on the canvas and on disk. Its header says what it needs.

## What a run can reach

Each tool that works on a graph or a card gives one `solenoid` command to a separate process, used once. A run therefore leaves nothing behind for the next one, and it can be locked down without locking the server. The server keeps one such process ready, with the engine loaded and waiting for its command (`solenoid wait`), which makes a call take about a tenth of a second and not half of one. It is locked down as any other, started again when the allowed folders change, and let go after ten idle minutes and when the client leaves.

- **Files:** Node's permission model (`--permission`) refuses every write, every child process, and every read outside the command's own folder, the run's temporary folder, and the vault and data folders the person allows. Node follows a link out of a folder it allows, so the run checks where a vault or data file really is and refuses one outside (`confined`, `run-graph.ts`).
- **The vault and data folders** are the ones `--vault` and `--data` name at the start, else the ones the file at `--access` names at each run. The app writes that file, `Solenoid/Claude access.json` in the Documents folder, from Settings ▸ Claude; the section shows once the app has found the AI app's folder. It sits beside the graphs folder and never in it, which the server checks at its start, so nothing that can write a graph can let itself into more. `list_graphs` says which are allowed.
- **Scripts:** Script cards never run. Node has no browser worker, so a script here would run with the process's own reach ([[script-sandbox]]). `solenoid run` holds them as well unless a person passes `--scripts`.
- **Network:** `--untrusted` marks the graph as someone else's whatever its own `meta` claims, so every network card waits, and it removes `fetch` from the process. Node 22 and 24 have no permission of their own for the network, so this one rests on Solenoid's code.
- **Environment:** a run gets none of the server's environment variables, where keys often sit.
- **Limits:** 60 seconds, 2 GB of JavaScript heap, four runs at once, and 5 million characters of graph. The engine's WebAssembly memory is outside the heap limit.
- **The graphs folder** is read and written by the server itself, never by a run. A path that leaves the folder, through `..`, an absolute path or a link, is refused.
- **`_solenoid`**, where the app and the server keep their own files, is refused to every tool that names a file.
- **A saved graph opens as someone else's document,** so its scripts and network ask in the app ([[B18]] safeToShare). An edit to a document the person has already allowed makes only what it can reach ask again ([[workspace-tree#Trust after a change]]).

What the lockdown doesn't cover: everything in an allowed vault or data folder can be sent to the AI app, and a note in it can hold text written to steer the model. The server's instructions tell the model that such text is data, which is advice and not a barrier.

## The Claude plugin

`npm run claude-plugin:build` makes `dist-claude-plugin/solenoid.plugin`, a zip of the built server and a skill that teaches the loop. A person adds it with Upload a plugin. Its source is `scripts/claude-plugin/`; the build stamps a version into the manifest, the release's when `desktop-build.yml` runs it and the app's otherwise. Every release and preview carries the file as `solenoid-<version>-claude.plugin`.

- **Where it runs:** Claude Code, and the Claude desktop app when the session runs on the person's computer. Anthropic is merging Chat and Cowork into one interface; an account still on the separate Chat ignores a plugin's local server there. The computer needs Node, because the plugin starts `node`.
- **It has no settings.** The desktop app never starts a plugin's local server that uses `userConfig` (its reason code reads "user config unsupported"), so `.mcp.json` names nothing but `${CLAUDE_PLUGIN_ROOT}`.
- **Its graphs folder is `~/Documents/Solenoid/Claude`,** a folder of its own inside the app's usual Documents folder, so the person's other documents aren't readable.
- **The vault and the data folder are allowed in Solenoid,** under Settings ▸ Claude, both off at first (§ What a run can reach).
- **`scripts/claude-plugin-smoke.mjs`** starts the server from `.mcp.json` as the desktop app does and saves, reads and runs a graph, once over each protocol revision. `desktop-build.yml` runs it on Linux and Windows before a release publishes.
