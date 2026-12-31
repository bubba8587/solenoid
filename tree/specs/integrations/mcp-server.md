---
aliases: ["MCP server"]
tags: [spec, integrations]
---
<!-- [[B13]] aiInScope, [[B18]] safeToShare, [[B7]] preAlphaBreakFreely -->

# Spec: MCP server

Serves [[B13]] aiInScope. An AI app such as Claude Desktop works in the Solenoid that is open on the person's computer: it looks up cards, reads and changes the graph on screen, runs graphs and formulas, and makes new documents. The Claude plugin holds a small launcher that speaks MCP to the AI app and hands every call to the desktop app, which does the work.

- **Files:** `scripts/launcher.ts` is the launcher; `crates/solenoid-channel` the channel; `src-tauri/src/agent.rs` the app's end of it. In `src/graph/agent/`: `tools.ts` (what is offered), `agentBridge.ts` (the page's end), `agentTools.ts` (the answers), `agentEngine.ts` and `agentWorker.ts` (the worker), and `runGraph.ts`, `editGraph.ts`, `readGraph.ts`, `cards.ts`, which the headless `solenoid` command shares.
- **Protocol:** the 2026-07-28 revision, which Claude Code speaks, and 2025-11-25, the one the Claude desktop app opens with. A client that asks for an older one is offered 2025-11-25. The older entry in `PROTOCOLS` goes once the desktop app speaks 2026-07-28 ([[B7]] preAlphaBreakFreely).

## The launcher

It works nothing out and touches no graph. It lists the tools from `tools.ts` without Solenoid, so starting the AI app never opens Solenoid. At the first call it reads the note the app leaves, connects, and keeps the connection. When nothing answers there it starts the program the note names and waits up to 60 seconds. On Windows it has Explorer start it: the Claude app is an MSIX package, and a child of its own could share its redirected AppData, so open with other documents, and close with it. With no note it says to install the newest Solenoid and open it once. The app checks every call against the same schemas, whatever the launcher checked.

## The channel

- **Only this person's programs.** A named pipe on Windows whose access list names the owner alone, a socket only the owner can open elsewhere, where the other side's user is checked too. No port is opened, so nothing on the network reaches it.
- **A new name and key at each start.** The app writes both, with its own path, to `agent.json` in its local data folder (`%LOCALAPPDATA%\com.solenoid.app` on Windows), readable by the owner alone. A connection says the key first; a wrong one gets silence.
- **What it can't stop:** a program already running as the person can read the note, as it can read their documents.
- **Lines of JSON,** `{id, tool, input}` answered by `{id, answer}`; `{cancel: id}` or a dropped connection ends the call in the app. A line holds 32 MB at most, and eight connections stay open at once.
- `agent.rs` holds a call until the page listens, sends it as an event, and gives back the answer that carries its ticket.

**The person is asked once,** at the first call: the window comes forward with "Let Claude use Solenoid?". Enter or a space typed at that moment doesn't answer it, and it waits for a dialog the person has open (`unprompted`, `confirmStore.ts`). Allow is kept in Settings ▸ Claude, where it can be turned off; Cancel holds until the app starts again. Until then no tool answers, the card list included.

## The tools

| Tool | What it does |
|---|---|
| `list_graphs` | The graph open, the cards selected, and the documents in the Claude folder |
| `read_graph`, `edit_graph`, `undo_edits` | One of those documents, the one open when no name is given |
| `save_graph` | A new document in the Claude folder |
| `run_graph` | The answers of a graph, given as text or as a document (with `cards` to run along with it and saved nowhere), with `set` typing into input cards and `out` naming the cards, or one output of a card (`Plan.best`), to return |
| `calculate` | One formula's answer |
| `check_graph` | The strict validator's issues, with nothing run |
| `find_cards`, `read_cards`, `read_guide` | Cards by what they do, a card's full entry, and the text form's grammar. An entry gives the shape of each setting a person fills in from a popup (`settingShapes.json`, read off the types by `scripts/setting-choices.mjs`), and one built another way is refused |

- **What it can reach:** the document open, wherever it is kept, and those in the file tree's `Claude` folder. No other document is named or read. A file in that folder that no document holds gets its document when a tool first names it.
- **An answer too long to send says so.** `run_graph` then gives every table as its size and first rows; a cut table never reads as a whole one.
- **Cards with no answer are named.** A held card, or one whose data didn't load, prints `null`, which reads as an empty value, so a note ahead of the answers names those cards and why. A card the run wasn't allowed to read for is told apart from one that failed, and the note says which of them have their data on the person's screen (`missingAnswers`, `runGraph.ts`).
- **A card still loading on the person's screen is said to be updating,** with what its status row says, never to be one that can't run (`updating`, `runGraph.ts`).
- **Every answer is keyed by the card's name,** since titles can repeat.
- **Solenoid's functions are the model's own tools.** The instructions and the plugin's skill tell the model to look up, count, total and calculate by running cards, never by reading values.
- **A graph is named as a person says it,** with or without its folder and `.json`, whatever the case. A name that fits none, or several, is answered with the list.
- **Refusing is for harm only.** A tool refuses when going on would lose the person's work, answer a wrong number without a word, or leave what it is allowed. Anything else it does in the way that was plainly meant, and says what it did. A refusal goes to the model, never to the person, and says what would work.
- **`save_graph` never replaces a document.** A taken name gets a number. The new graph takes the screen only from an example nobody has touched; otherwise a notice offers to open it.

## What a run points out

`runNotes` (`runNotes.ts`) puts a line ahead of the answers for each thing in the cards they come from that is wrong and looks right. After an edit, only what the edit brought is said.

- **A Join that repeats left rows,** with the keys that match more than one right row, since every total after it counts them again.
- **A filter that dropped rows for an error in the column it tests,** with the error, since the first sign can otherwise be a Solver with no plan many cards on.
- **A List Input holding one item with two or more commas,** its quotes having kept them.
- **The units of table columns** (`unitNote`), which rows keyed by column name leave out.

## What the model is told, and when

What the plugin tells the model follows the app: an agent that finds the two apart changes the plugin's words and its skill without asking (author 2026-12-30: "You may freely change the plugin to match the app. I expect that to be done autonomously"). Each claim about an answer is run before it is written.

A client cuts long instructions and tool descriptions short: Claude Code at 4,096 characters, older versions at 2,048. What the model needs is therefore spread by when it needs it. A lesson is written as how the app works, never as a warning about one formula.

- **When looked up:** `find_cards` gives the cards for a job and the formula functions that do the same, `read_cards` a card's entry or a function's arguments by name, `read_guide` the grammar, how blanks work and the name of every function (`functions.ts`, from the catalog and the signature table, so a new function is listed by itself).
- **With the tool:** `run_graph`'s description holds the card lines for the usual questions.
- **Always:** the instructions hold only what changes an answer and where to look, in 2,000 characters. `scripts/claude-plugin-smoke.mjs` fails when they or a tool's description pass that.

## Reading a graph

- **The text is the graph.** It never means anything the card wouldn't: a setting left out is the card's own default, in the app, the engine and the text alike, and no rule applies to the text alone. What a card does (its operation, a filter's tests) is said even at its default.
- **It is the graph on screen,** edits not yet saved included. Reading takes nothing from the field being typed in.
- **Only what was chosen.** `read_graph` leaves out the layout, the sizes cards were measured at, and every setting that repeats the card's default (`shortCard`, `graphDefaults.ts`), which is half to two thirds of a small graph. A card whose short form wouldn't build the same card again is given whole, so the text runs to the same answers as the save.
- **Long tables are cut, and say so.** A setting over 3,000 characters is given as what it holds: a table's row count, its columns with their types and first values. The limit drops to 600 and then 150 until the graph reads in 50,000 characters. Every cut value opens with the same mark (`CUT`), and a card or graph sent back holding one is refused, since saving it would lose the rest. `read_graph` with `cards` gives the named cards whole.

## Editing a graph

`edit_graph` takes settings to change on cards already there (`change`, in the text form's own spelling, a cable as `"a<-"`), whole card lines to add or replace (`cards`), rows to add, set or take out of a Frame Input's own table (`rows`, a row named by what its cells hold or by its number, checked against the columns and their types), names of cards to take out (`remove`), and columns of such a table to add, set, rename or take out (`columns`, `editColumns.ts`), which names the cards that still say a name that went. Every other card, the layout and the side tables stay as they are.

- **One call can edit and ask.** `ask` takes card lines to run on the graph as edited, answered and saved nowhere. Of a chain of cards the last answers.
- **It answers with what moved.** The graph is run before and after, and every answer that differs is told, new errors first. A table or list past a card's preview is told as how many rows it has, how many changed and any new error cells; `detail` gives its first rows before and after.
- **`dry_run`** answers the same and changes nothing.
- **The person's changes win.** The app keeps each graph as the model last read it; one it never read is edited as it stands. What the person changed since is merged with the edit ([[workspace-tree#Changes on both sides]]) and told. Where both set one thing the person's stands, the rest goes in, and the answer says what was left out. When the person removed a card the edit changes or builds on, nothing changes: an edit wired to a card that is gone would answer from an empty input.
- **No lock.** The edit is worked out on a copy in the worker, and the graph on screen is compared with that copy just before the edit goes in. If the person changed it meanwhile the edit starts over, three times at most. What they do while the edit's own pass waits on a file stays, as an undo step of its own (`applyGraphDelta`). An edit whose document has left the app's reach by then, or that Claude was turned off under, doesn't land.
- **One undo step** on the canvas ([[canvas-interactions#Undo history]]), the changed cards lit and named in a notice. A document that isn't open changes in the library. Either way its file is written as after the person's own edit.
- **`undo_edits`** takes the model's latest run of edits back out by merging the graph from before them, the graph as the last one left it, and the graph as it is, so what the person changed since stays; called again it brings the edits back. The copies are kept in memory until the app closes.
- **Added cards land as a block.** Those cabled to each other are laid out in columns along their cables, and the block goes to the first free place right of the card that feeds it most, past that card's group (`freeSpotRightOf`, as Record Cards uses); else left of what it feeds; else under everything (`placeAdded`). With `group` they join that group instead: under its cards, or beside them where only that keeps the grown box clear, and cards the box would cover move down (`placeInGroup`).

## What a run can reach

Every tool's work runs in a web worker with an engine of its own, never on the canvas's. A graph that never ends can't stop the window from drawing, and the app ends it at 60 seconds or when the AI app cancels. Jobs run one at a time. The worker is let go after five idle minutes, and when the allowed folders change.

- **Files:** none, except through the page, which answers reads only and only inside the vault and data folders allowed at that moment (`held`, `agentEngine.ts`). A path holding `..` is refused, and so is a link that leads out of the folder (`agent_real_path`).
- **The vault and data folders** are allowed under Settings ▸ Claude, both off at first. `list_graphs` says which are. A folder that is set and not allowed fails in the run; the demo vault stands in only where the app itself reads it, for want of a folder.
- **Scripts:** Script cards never run.
- **What is on screen already:** a card of the open document that went online or ran a script doesn't run again. The page hands the run what the card was given and what it answered (`onScreen`, `agentTools.ts`), and the run takes that answer where the card is set the same and fed the same there (`takeLive`, `runGraph.ts`). Asked anything else, it waits. A card reading files is never handed over, and one fed by a folder not allowed is fed differently in the run, so it waits too.
- **Network:** every run counts the graph as someone else's, so every network card waits, and the worker removes its own ways out before its first job (`agentWorker.ts`). These rest on Solenoid's code and the app's content policy; no lock of the operating system's stands behind them.
- **A graph the model makes is someone else's document,** so its scripts and network ask in the app ([[B18]] safeToShare). An edit to a document the person has already allowed makes only what it can reach ask again ([[workspace-tree#Trust after a change]]).

What this doesn't cover: everything in an allowed folder, and in the graph that is open, can be sent to the AI app, and it can hold text written to steer the model. The instructions tell the model that such text is data, which is advice and not a barrier.

## Trying it whole

`scripts/agent-edit-rig.mjs` runs the desktop app and the launcher together on Linux, a person's side and an AI app's side, and checks the promises above on the canvas and on disk. Its header says what it needs. The channel's own tests (`crates/solenoid-channel/tests/channel.rs`) run on Linux and Windows.

## The Claude plugin

`npm run claude-plugin:build` makes `dist-claude-plugin/solenoid.plugin`, a zip of the launcher and a skill that teaches the loop. A person adds it with Upload a plugin. Its source is `scripts/claude-plugin/`; the build stamps a version into the manifest, the release's when `desktop-build.yml` runs it and the app's otherwise. Every release and preview carries the file as `solenoid-<version>-claude.plugin`.

- **Where it runs:** Claude Code, and the Claude desktop app when the session runs on the person's computer. The computer needs Node, because the plugin starts `node`, and the Solenoid desktop app.
- **It has no settings.** The desktop app never starts a plugin's local server that uses `userConfig` (its reason code reads "user config unsupported"), so `.mcp.json` names nothing but `${CLAUDE_PLUGIN_ROOT}`.
- **Versions:** the note and the greeting carry the channel's version, and a launcher that meets another says to update both.
- **`scripts/claude-plugin-smoke.mjs`** starts the launcher from `.mcp.json` as the desktop app does, with no Solenoid and then with a stand-in at the channel's end, over each protocol revision. `desktop-build.yml` runs it on Linux and Windows before a release publishes.
