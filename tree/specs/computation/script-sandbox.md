---
aliases: ["Script sandbox"]
tags: [spec, computation]
---
<!-- [[B17]] -->
<!-- [[B17]] typedValueModel, [[C24]] arraySemantics -->

# Spec: Script sandbox

Serves [[B17]] typedValueModel. This spec defines the Script node's syntax rules, argument and result coercion, foreign-document trust gate, Web Worker isolation, and timeout handling.

The **Script** node executes user-written JavaScript functions on cabled inputs and folds returned values back into Solenoid's typed value model. Each parameter becomes an input socket, arguments convert to plain JavaScript values, and execution runs inside a Web Worker stripped of network and storage APIs so runaway or careless code cannot freeze the app or reach the network.

The node is named Script rather than Code because CODE is an Excel function ([[B16]] oneFormulaSurface). Unlike Expression's Number/Text/Date/Auto switch, Script declares no result type because JavaScript values carry their own runtime types.

| File | Role |
|---|---|
| `nodes/script.ts` | The node: sockets from the function's parameters, arguments in, result out |
| `nodes/scriptRun.ts` | The evaluator: parse, compile, call, make the result clonable |
| `scriptWorker.ts` | The worker: removes the input and output routes, then handles calls |
| `scriptExecutor.ts` | The main-thread client: one shared worker, the call queue, the time limit |
| `nodes/scriptCoerce.ts` | Converts the arguments to JavaScript and folds the returned value onto the value model |

## The source

- **Storage and syntax:** Source text persists in the node's `expr` field (the same key used by Expression) and edits go through `applyScriptChange`. The source must be a single function expression — `(a, b) => …`, `a => …`, or `function name(a, b) { … }` — optionally `async`, and optionally preceded by `//` or `/* */` comments. `scriptParams` extracts the parameter list:
  - Each parameter must be a plain identifier (never destructured, defaulted, or a reserved word), rejecting invalid forms with "Parameters must be plain names, not "…"" because each parameter becomes a named input socket.
  - Duplicate parameter names are rejected with "Parameter "…" appears twice".
  - Any source without a recognizable function head displays "Write a function: (x) => x * 2".
- **Dynamic sockets:** On each commit, `_rebuild` adds a `trueany` input socket for every new parameter and returns departing names so the caller prunes departing cables before removing sockets ([[input-cable-pruning#The ordering rule]]).
- **Compilation:** `compileScript` compiles the source via `new Function("Solenoid", "\"use strict\"; return (…);")`, displaying "Write a function: (x) => x * 2" if the evaluated result is not a function. Compiled functions are cached by source text, clearing the cache once it exceeds 64 entries.
- **`Solenoid` global:** The sole exposed global is frozen `Solenoid` with one method, `Solenoid.date(serial)`, which tags numeric date serials because JavaScript values already carry their own types except for distinguishing date serials from plain numbers. `Solenoid.date` maps over lists, passes `null` and `Date` instances through unchanged, and tags anything else as `{ __solDate: v }` for the coercer to validate as a finite number.
- **Volatility and caching:**
  - `scriptIsVolatile` scans the source text for `Math.random`, `Date.now`, `new Date()`, `crypto.getRandomValues`, `crypto.randomUUID`, and `performance.now`.
  - When matched, the Script card displays a Recalculate button ("Run the script again", matching F9) and holds its result between recalculations ([[C23]] calcModes). The node caches the outcome together with the recalc generation, source text, and converted argument values (compared cell by cell by value so identical upstream recalculations preserve the cached result and clock scripts retain the last F9 timestamp).
  - A new recalc generation (F9, Recalculate, or any `requestRecalc` trigger), edited source, or changed argument runs the script again. All outcomes (including errors) are cached, whereas a foreign script waiting for approval caches nothing so pressing Run starts it fresh.
  - Non-volatile scripts are not cached because re-running them on identical inputs produces identical results; caching only volatile scripts keeps the rule scoped to draws and clocks. Because scanning inspects source text rather than semantics, a renamed alias escapes detection (running on every pass with no Recalculate button) while a string literal can trigger a false match (harmlessly caching a deterministic result).

Tests: `script.test.ts`: verifies `scriptParams` on arrow, bare-arrow, function, async, and commented heads while rejecting non-functions, destructured/defaulted parameters, reserved words, and duplicates; `scriptIsVolatile` detecting volatile globals while ignoring pure scripts and argument-built `Date` objects; volatile result caching across identical and forced passes, re-running on F9, input changes, or source edits, and caching clock reads; default script and socket on new nodes; `_rebuild` reporting added/departing parameters; persistence of source and both literal maps, including parameters colliding with saved field names across paste.

## One call

```mermaid
flowchart TD
    d["the card's data()"] --> c{"compiles?"}
    c -->|"empty"| nul["null"]
    c -->|no| syn["#SYNTAX!"]
    c -->|yes| args["each argument to plain JS<br>(a Frame as rows, a Cube as<br>nested rows; a LAMBDA is #TYPE!)"]
    args --> e{"an error anywhere<br>in an argument?"}
    e -->|yes| ee["that error,<br>the script never runs"]
    e -->|no| w["to the worker: network and<br>storage names removed,<br>a 1 s limit"]
    w -->|"throws or times out"| val["#VALUE!"]
    w -->|"returns"| clone["made clonable,<br>back to the main thread"]
    clone --> fold["folded onto the value model;<br>the result socket takes its family"]
```

1. **Syntax check:** The Script node's `data()` returns null for an empty source, and `#SYNTAX!` with the compile message when compilation fails. For immediate card feedback, `checkScript` constructs the `Function` on the main thread without calling it so a malicious source such as `x => x, (code), x => x` can never execute on the main thread when checking or loading a document. Only the worker executes the source, so "Write a function" for non-function results comes from the worker.
2. **Argument reading:** Each parameter takes its wired value or typed inline literal, converted to plain JavaScript via `scriptArgToJs` (below). Parameters are keyed value slots ([[inline-literal-maps#Wildcard slots]]): unwired slots parse keyed text according to their type button (`readKeyed`), an empty unwired input becomes `undefined`, and a wired blank becomes `null`.
3. **Deep error propagation:** Any error anywhere inside an argument at any depth (a list cell, table cell, or converted Frame row) immediately becomes the result without invoking the script ([[C24]] arraySemantics at cell grain, because the engine's error guard inspects only whole-value errors).
4. **Worker dispatch:** `executeScript(src, args)` sends `{ id, src, args }` with a fresh request id to the worker and starts the timeout timer.
5. **Worker execution:** Inside the worker, `invokeScript` compiles (using the cache), calls the function, and awaits any returned promise. Runtime exceptions become `#VALUE!` formatted as `Name: message`, compile errors become `#SYNTAX!`, and the card shows the message beneath the source field.
6. **Clonability pass:** The returned value passes through `toClonable` before crossing back to the main thread. Functions, symbols, `Map`, `Set`, and values nested deeper than 7 levels become an `__unclonable` marker, while typed arrays flatten to plain arrays. The 7-level cap clears the deepest valid structure (Cube rows holding Frame rows holding lists) with one level to spare.
7. **Result coercion and socket typing:** On the main thread, `coerceScriptResult` converts the value into Solenoid's value model (below). The result socket adopts the returned value's type like any wildcard output ([[socket-lattice]] req. 9): a list's family at the combo rung, a table at its matrix type, or a Frame or Cube as itself. A result with no type information (empty list, all blanks, or all errors) keeps the previous socket type ([[socket-lattice#Requirements]]).

Tests: `script.test.ts`: verifies that constructing a node (as on document load) never runs its source; plain JS conversion of scalars, lists, and matrices; wired blank as `null` vs. empty unwired as `undefined`; unwired typed numbers and text; unrun propagation of nested error cells (including Frame cells); empty source returning blank, syntax failure `#SYNTAX!`, and runtime throw `#VALUE!` with message; result socket type adoption and retention across empty outputs; `toClonable` markers and typed-array flattening; awaiting `async` functions; cached result updates and error clearing on success.

## The arguments

Although formulas exclude Frames and Cubes ([[C15]] matricesInFormulas), Script is the advanced surface and accepts and returns them directly while keeping every input and output an ordinary typed Solenoid value.

`scriptArgToJs` converts inputs into the same shapes `coerceScriptResult` accepts so scripts compose cleanly:

- **Frames:** A Frame converts to an array of `{name: value}` row objects. Lazy Frames and head-N previews materialize in full via the preview's `__ref` handle first so data is never silently truncated. Date columns and date-typed inputs convert to JavaScript `Date` objects (UTC midnight for whole days) so dates never arrive as serials ([[C137]] datesNeverSerials), and returned `Date` objects convert back to dates. Unit-locked columns pass as their stored typed magnitudes.
- **Cubes:** A Cube converts to an array of rows whose cells may hold nested row arrays (materialized nested Frames or Cubes) or lists. Unit cells currently unwrap to display magnitudes; Script is unit-blind today, which is a tracked gap rather than a rule ([[C25]] firstClassUnits; `docs/queue/engine.md` § Units and formatting, cards that strip units).
- **Unsupported objects:** A LAMBDA, chart, or document has no script representation and returns `#TYPE!` ("A script reads data values; a lambda has no script form", or the matching chart/document wording) before the worker runs.
- **Other values:** Scalars, lists, and tables pass through unchanged.

Tests: `script.test.ts`: verifies Frame round-tripping as row objects, Cube conversion with nested rows and lists, `#TYPE!` rejection of LAMBDAs before execution, and `Date` round-tripping for date columns and date-typed inputs.

## The result

`coerceScriptResult` accepts four shapes: scalars, lists, rows of values (lists of lists), and `{name: value}` row objects (any plain object other than `Date`, an error, a `Solenoid.date` tag, a complex number, or an `__unclonable` marker).

**Cell conversion by JavaScript type:**

| Returned | Becomes | Family |
|---|---|---|
| `null`, `undefined` | blank | none |
| an error value | itself | none |
| `Solenoid.date(n)` | the serial `n`; `#TYPE!` "Solenoid.date takes a date serial number or a Date" when `n` is not finite | date |
| a `Date` | its serial; `#DOMAIN!` for an invalid date | date |
| a number | itself; `#DOMAIN!` "The result is not a number" for NaN | number |
| a `bigint` | a number; `#OVERFLOW!` beyond the safe-integer range | number |
| a boolean | itself | logical |
| a string | itself | text |
| a complex number | itself | complex |
| anything else | `#TYPE!` "Returned …; return numbers, text, booleans, dates, lists of them, or {name: value} rows" | none |

- **Single-typed containers:** Every list and table must contain a single value family; mixing families returns `#TYPE!`, as a formula's mixing answer does ([[value-semantics#The kinds]]; `#AMBIGUOUS!` is only a date that reads two ways). Heterogeneous records belong in a Frame, whose rows can hold mixed types while each column keeps one type.
- **Shape rules:**
  - **Scalars and lists:** A scalar coerces as a single cell; a list coerces cell by cell, with `[]` producing an empty list with no family.
  - **Tables:** A list of lists builds a table, padding ragged rows with `null` to match standard broadcasting. Deeper list nesting returns `#SHAPE!` "Returned rows nested deeper than a table", and mixing rows with plain values returns `#SHAPE!`.
  - **Frames:** `{name: value}` row arrays (or a single row object) build a Frame whose columns follow key first-appearance order and take types from their cells: mixed-family columns return `#TYPE!`, complex columns return `#TYPE!`, all-blank or all-error columns default to text, keyless rows return `#SHAPE!`, and mixing row objects with other values returns `#SHAPE!`.
  - **Cubes:** Whenever any row cell holds a list or nested row object, the rows build a Cube (`CubeCell`), the container allowing heterogeneous cells. Nested lists of row objects build nested Frames or Cubes, and other lists coerce cell by cell. Structural refusals inside nested builds (`#SHAPE!` or `#TYPE!`) abort the entire result, while a single bad cell remains a per-cell error.
- **Result socket typing:** Number, text, and date results select their matching result sockets. Logical and complex values are first-class but share the wildcard socket (`auto`). Frames select `frame` and Cubes select `cube`, swapping the output socket; mixed or empty votes leave the socket type unchanged.

Tests:

- `script.test.ts`: verifies type preservation and blank/error passthrough; `Solenoid.date` lifting serials and lists while rejecting non-serials with `#TYPE!`; `#TYPE!` on mixed lists/tables while boolean lists ride the wildcard; Frame construction from `{name: value}` arrays or single objects with missing keys as blanks and `Date` columns typed as date; `#TYPE!` on mixed Frame columns and `#SHAPE!` on mixed rows/values; Cube construction for nested rows or lists; `#TYPE!` for functions/unclonables and `#SHAPE!` for deeper/mixed nesting; null padding on ragged rows; `#OVERFLOW!` on out-of-range `bigint`.
- `spreadLimit.test.ts`: verifies `coerceScriptResult` handles more rows than JavaScript's function-argument spread limit.

## A document someone else wrote

- **Document-level trust gate:** Script nodes inside a foreign document (opened or imported from outside the app, [[live-connections#The network gate]]) do not run until explicitly allowed ([[B18]] safeToShare). `requestScript` (`scriptGate.ts`) checks permission before reading arguments: waiting nodes output blank and show "Someone else wrote this script. It runs when you allow it." beside a **Run** button. On the next tick, a single sticky notice prompts for all waiting scripts ("This document has N scripts someone else wrote. Run them?"), mirrored by a Run button in Settings, Data while any wait. Calling `allowScripts()` stores `scriptsAllowed` in document metadata, marks waiting cards edited, and runs a compute pass. Script trust is independent of network trust ("always allow" for network does not unlock scripts); importing a file clears any stored grant, and AI rewrites keep the original document's trust (`docMetaStore.keepTrust`).
- **Cross-document paste and rewrites:** Copying cards out of a foreign document stamps each copied card with the ungranted permissions of its source (`foreignCardStore.ts`, persisted on the card as `foreign: { scripts, network, elsewhere }`), propagating onto composite inner cards on paste. When pasted into the user's own document, only marked cards wait: `scriptsAllowed(id)` and `networkAllowed(id)` consult both the card mark and the document grant, and Run or Allow clears the corresponding flag on marked cards. The `elsewhere` flag records external authorship permanently and is never cleared by Allow: `writtenElsewhere(id)` remains true just as for every card in a foreign document, ensuring File Link prompts before opening ([[reports-and-notes#What is sanitized, and where]]) and HTTP fetches stay blocked from localhost and private networks ([[live-connections#HTTP]]). The text form stores `foreign` marks in its positions table so undo, autosave, and reopen preserve them. AI rewrites preserve card marks by text-form name (`keepCardTrust`, `textForm.ts`): a rewrite's `foreign` field can only add flags (never clear them), and if a marked card's name disappears due to renaming, every card of that type not named as one of the user's own inherits the mark so renaming cannot bypass the gate.

Tests:

- `scriptGate.test.ts`: verifies that the user's own document runs scripts immediately, a foreign document pauses scripts until allowed and persists the grant, and AI rewrites preserve the original document's trust.
- `foreignPaste.test.ts`: verifies that pasted foreign scripts pause in the user's own document until allowed, marks persist across save and load, cards copied from the user's own document paste unmarked, marks match by text-form names, and `elsewhere` outlasts every Allow.

## The worker

- **Shared lifecycle:** One shared module worker spawns on the first call and runs one script at a time while the executor queues pending calls. Loading a new graph (opening a document or undoing) retires the worker immediately or once its in-flight call settles (`retireScriptWorker`), preventing state from leaking across documents.
- **Removed globals and CSP:** Before its first execution, the worker deletes `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `WebTransport`, `RTCPeerConnection`, `importScripts`, `indexedDB`, `caches`, `BroadcastChannel`, `Worker`, `SharedWorker`, `Notification`, `navigator`, and `postMessage` from its global scope and prototype chain while retaining a private handle to `postMessage` for replies. Because `import()` is syntax and cannot be deleted, the worker file's Content-Security-Policy (`default-src 'none'; script-src 'unsafe-eval'` in `vercel.json`; desktop CSP restricts to bundled scripts) blocks network imports so clicking Run never grants network access (`siteMeta.test.ts` checks that the header names the worker file).
- **Isolated bundle:** `scriptRun.ts` imports nothing from the app (no React and no DOM-touching modules), serving as the entire worker bundle as well as the inline evaluator on Worker-free hosts.

## The time limit

- **Main-thread timeout:** To prevent runaway loops from freezing the app (including on autosave reopen), the timeout timer runs in the executor rather than inside the potentially stuck worker. Timing starts when the call is sent to the worker, excluding queue wait time. Any call still running after `SCRIPT_TIMEOUT_MS` (1000 ms) resolves to `#VALUE!` "Timed out after 1 s", terminates the worker, and starts the next queued call on a fresh worker.
- **Uncaught worker errors:** An uncaught worker error (such as a throw inside a timer, a CSP eval refusal, or a bundling fault) resolves the running call to `#VALUE!` with the reason and retires the worker so the queue continues on a fresh one. Late errors thrown by an already-settled call land on whichever call is running at that moment, and request-posting failures resolve that call to `#VALUE!`.

Tests: `scriptExecutor.test.ts` (using a stand-in worker): verifies two concurrent 600 ms scripts both finish, an overtime call times out alone with the next running on a fresh worker, and an uncaught worker error fails only the active call.

## Hosts without Workers

In vitest and other headless environments without Web Workers, `executeScript` runs `invokeScript` inline with no time limit. It deep-copies arguments first with `structuredClone` (matching worker message cloning) so a script mutating an argument never modifies an upstream node's cached value.

Tests: `script.test.ts`: verifies that mutating an argument inside a script never edits the caller's array.

## Desktop security policy

Because `new Function` executes on both the main thread and inside the worker, the desktop Content-Security-Policy (`src-tauri/tauri.conf.json`) must permit `'unsafe-eval'` in `script-src`. Without it, every Script node fails with a policy refusal error.

Tests: `desktopCsp.test.ts`: verifies that the desktop policy's `script-src` permits eval.
