---
aliases: ["Alert node + Alerts HUD"]
tags: [spec, computation]
---
<!-- [[C23]] -->
<!-- [[C23]] calcModes -->

# Spec: Alert node + Alerts HUD

Serves [[C23]] calcModes. This spec defines the Alert node's trigger modes, status output, firing rules, and the right-side Alerts HUD column.

The **Alert** node watches an input value and raises a notification whenever a configured condition is met. Each firing appears in two places: a toast notification and the Alerts section of the HUD (the column of floating panels on the right edge of the screen).

- **Files:** `AlertNode` lives in `nodes/display.ts` (raising alerts reported by its Rust body), its card lives in `components/AlertNode.tsx`, its Rust body `alert` lives in `crates/solenoid-core/src/nodes/docs.rs` ([[node-bodies]]) and computes status, firing keys, and messages, the alert log lives in `alertStore.ts`, and the HUD column lives in `components/HudStack.tsx`.

## Modes

The Alert node's trigger dropdown selects both the condition and which input sockets are active. It is an argument persisted as **`condition`** rather than an op ([[C26]] opArgDistinct). `ALERT_MODE_KEYS` maps each mode to its live sockets:

| Mode (`condition`) | Dropdown label | Live sockets | Triggered when |
|---|---|---|---|
| `range` (default) | Out of range | `value`, `low`, `high` | `value` is below `low` or above `high` |
| `equals` | Equals | `value`, `target` | `value` exactly equals `target`; the `target` socket is labeled "Match" |
| `boolean` | Is true | `value` | `value` is a real `true` or exactly `1`; any other nonzero number is not true because logicals are first-class and bridge to numbers only as 1 and 0 |
| `text` | Text contains | `text`, `match` | `text` contains `match`; an empty `match` never triggers |

- **Socket visibility and pruning:** The Alert node carries the full set of sockets at all times, while the card displays only the active mode's keys. When the mode changes, the component calls `dropInputCables` ([[input-cable-pruning#The ordering rule]]) to remove cables on sockets hidden by the new mode before updating the mode.
- **Literals and wired blanks:** An unwired socket falls back to the node's typed inline literal (defaults: `value` 50, `low` 0, `high` 100, `target` 0, `text` and `match` empty). A wired socket always takes precedence over its literal, even when its cable carries a blank object ([[D86]] blankRoles).

Tests:

- `alertNode.test.ts`: `condition` survives a save; `boolean` mode requires a real `true` or `1` rather than any nonzero number; `equals` fires on a match; `text` fires when the text contains the match.
- `wiredNull.test.ts`: in `range` mode, a wired blank High makes the status null instead of falling back to the inline literal 100, whereas an unwired High uses the literal bound.

## The status output

The Alert node's `result` socket (labeled "Status") outputs a numeric code or null:

- It outputs `0` when the condition is calm.
- In `range` mode, it outputs `1` when `value` is below Low and `2` when `value` is above High.
- In every other mode, it outputs `1` when triggered.
- It outputs null when a required input is missing, indicating that the status is unknown.

A list input object produces a list of statuses, one per element, with per-cell errors or blanks passing through as non-alerting cells.

- **Card readout:** The Alert card's value box shows a neutral dot and label rather than a pass or fail mark, because an Alert monitors and notifies without judging. Calm states display "in range", "no match", "false", or "no match" depending on mode; triggered states display "below" or "above", "equal", "true", or "match". A list displays "all clear" or "some out". Triggered states use the theme's amber accent color, and calm states use `--text-dim`.

Tests: `alertNode.test.ts`: a blank or error cell in a list is treated as non-alerting, and the list's message counts only the alerting cells.

## When it fires

The Alert node fires on status transitions rather than repeated boolean checks. Outward effects such as alerts fire only when the status changes, stay silent while the status remains unchanged, and stay silent while a document loads ([[compute-pass#Rebuild scopes]]). The Rust body decides what fires, and TypeScript raises it:

1. A null status means the state is unknown. The body emits nothing new, so nothing fires and the previously recorded status remains in effect.
2. Otherwise, the body emits the status key (`alertKey`, combining the mode and the status number or comma-joined list) and, if any cell is alerting (nonzero), the notification text (`alertMessage`; otherwise null).
3. `AlertNode` lists `alertKey` in `static coreWatch`, so the engine invokes `coreWatched()` whenever a run changes it ([[graph-core]] § Direct calls). Including the mode in `alertKey` ensures a mode switch compares fresh against the new mode.
4. `coreWatched()` first removes the node's earlier alerts from the log because their status no longer holds, then raises `alertMessage` unless it is null or the graph is rebuilding (`isGraphRebuilding()`), preventing document or seed loads from replaying old alerts. Both steps run through `restateAlert` in `alertStore.ts`. A recompute following a rebuild still runs inside the rebuild scope while still recording its `alertKey`.

```mermaid
flowchart TD
    s["this run's status"] --> nul{"null (unknown)?"}
    nul -->|yes| skip["nothing shown:<br>nothing fires, nothing remembered"]
    nul -->|no| show["the body shows alertKey (mode and status)<br>and alertMessage (null when calm)"]
    show --> chg{"alertKey changed?"}
    chg -->|no| calm["silent"]
    chg -->|yes| drop["the card's old alerts<br>leave the HUD"]
    drop --> rb{"the graph rebuilding,<br>or no message?"}
    rb -->|yes| quiet["nothing fires"]
    rb -->|no| f["fireAlert: a HUD event<br>and a toast"]
```

- **Range transitions:** In `range` mode, transitions from calm to LOW, calm to HIGH, and LOW to HIGH (in either direction) all fire. Staying at LOW or HIGH stays silent, and returning to calm stays silent while clearing the card's alert from the HUD.
- **HUD vs. toast lifetime:** The HUD keeps at most one alert per card (reflecting its current status), while any toast already displayed finishes on its own.
- **New nodes and mode switches:** A newly created Alert node holds no prior key, so a node created in an alerting state or switched into a condition that is already met fires once.
- **Composite By-Row cap:** The Composite node's By-Row cap alert follows the same rule: it clears from the HUD once By-Row no longer exceeds the cap (when the rows fit, the source empties, its port disconnects, or another run mode runs).
- **Expect node:** The Expect node (`nodes/quality.ts`, `expect` in `docs.rs`) uses the same mechanism with the set of failed check kinds as its key, ignoring which cells failed or how many. A different cell failing the same check stays silent, a new check kind joining the failures fires, and recovery to zero failures stays silent and re-arms the next failure.

Tests:

- `alertNode.test.ts`: the engine's direct call fires on a status change and stays silent while the graph rebuilds; a node created out of range fires on its first run; calm to alert fires once, a held status stays silent, and returning to calm re-arms and clears the card's alert; transitioning from LOW to HIGH leaves only the HIGH alert; every change between Low and High fires; switching modes into an already-met condition fires once.
- `quality.test.ts`: Expect fires only when the set of failing check kinds changes, including through the engine's direct call.
- `connectionStore.test.ts`: refreshing a live connection changes the value reaching an Alert node and its status change fires.
- `sourceInvariants.test.ts`: every node file that fires an alert checks the `isGraphRebuilding` gate.

## Firing

`fireAlert(...)` in `alertStore.ts` is the single entry point for raising alerts:

- **Alert log:** Calling `fireAlert(...)` records a transient, unsaved event (`id`, `nodeId`, `label`, `kind`, `message`, `time`) in `alertStore`, ordered newest first and capped at 50 events.
- **Toast:** Calling `fireAlert(...)` pushes a toast through `pushNotice` (`noticeStore`), mapping `info` to info, `warning` to warn, and `critical` to error. The Alert node always fires with kind `warning`.
- **Messages:** The Rust body formats a neutral observation prefixed with the card's label (or "Alert" when the label is blank), printing numbers as unformatted numbers ([[C118]] formatTravelsWithValue):
  - Range (single value): "Tank: 150 above 100" or "Tank: 3 below 10".
  - Range (list): "Tank: 2 below 10, 1 above 100".
  - Equals: "Tank: equals 7".
  - Boolean: "Tank: is true".
  - Text: `Log: contains "error"`.
- **Lifecycle and dismissal:** `alertStore` registers `forget` and `forgetAll` with the node-store registry ([[stores#The rules]]) so deleting an Alert node removes its events and a full-graph rebuild clears the log. Each HUD event provides a dismiss button (`alertStore.dismiss`), and right-clicking anywhere on the Alerts section opens a menu with Clear All (`alertStore.clear`).

Tests: `alertNode.test.ts`: verifies the range message ("Temp: 150 above 100"), list message, and text mode message carrying the card's label.

## The HUD column

`HudStack` renders a single portal into `document.body` that owns the fixed right-side column and stacks four sections top to bottom:

1. `PinLayer` (pinned cards, [[pinned-cards#The HUD list]])
2. `AlertLayer` (fired alerts)
3. `ProblemsPanel`
4. `CommentsPanel`

Each section renders nothing when empty, so the column remains invisible until used and each section's trigger button aligns directly below whatever appears above it regardless of item count.

- **Layout (`hudStack.css`):**
  - The column is positioned at `top: calc(var(--chrome-top, 66px) + 58px)` (124px below the top with default chrome, below the nav pill) and `right: 12px`.
  - It uses a 10px vertical gap, right alignment, a maximum width of 260px, and `pointer-events: none` so clicks in the gaps pass through to the canvas while chips and buttons re-enable pointer events.
  - On mobile, it uses `top: calc(136px + env(safe-area-inset-top))` to stay below the Fit/Lock pill, with a maximum width of `min(260px, 100vw - 24px)`.
  - A docked Report shifts `right` by the dock width (`ReportOverlay.css`), and a docked Inspector shifts `right` on desktop (`InspectorPanel.css`) while hiding the column on mobile.
  - Presenter mode hides the column (`PresentationOverlay.css`).
- **Component structure:** `HudStack` is not a generic panel API. Each section is an independent component managing its own state, trigger button, and `registerChrome` call, so adding a panel means adding a sibling component directly inside `HudStack`.
