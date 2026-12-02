---
aliases: ["TaskNotes", "Write Tasks"]
tags: [spec, integrations]
---
<!-- [[B1]] obsidianBet, [[B18]] safeToShare, [[D62]] demoVaultResolution, [[C44]] dateSerials, [[B11]] maximalMerge -->

# Spec: TaskNotes

Serves [[B1]] obsidianBet. TaskNotes is an Obsidian plugin that stores each task as a note and exposes a local HTTP API. Two Solenoid nodes integrate with it: the **TaskNotes** node reads tasks, calendar events, and status counts, while the **Write Tasks** node creates and updates tasks from input rows. [[vault-bridge]] lists their neighboring nodes and processes; fetching, caching, network permission prompts, and refresh behavior follow [[live-connections]].

- **Files:** URL construction and pure data conversions live in `taskNotesApi.ts` (with no network calls), and both node classes live in `nodes/taskNotes.ts`.

## Reaching the API

- **Address:** The base URL comes from the "TaskNotes API" setting. Leaving the setting blank defaults to `http://localhost:8080`, addresses without `http://` receive that prefix, and trailing slashes are removed.
- **Authentication:** The API token is pasted on the TaskNotes node and stored alongside the app's other API keys rather than inside the document. When a token is set, requests include `Authorization: Bearer <token>`; when empty, no authorization header is sent.
- **Response envelope:** Responses use a `{ success, data }` JSON wrapper. A response with `success: false` fails with the API's own error text, and a non-JSON response fails with "the reply was not JSON". A bare JSON response without a wrapper is accepted directly as the data payload.
- **Demo mode:** When "Use demo vault" is enabled with no address configured, or on a marketing page that forces demo mode, the TaskNotes node returns a fixed set of demo tasks, events, and counts without making any network requests ([[D62]] demoVaultResolution).
- **Network gating and errors:** A real API address is contacted only after the user allows the network prompt ([[B18]] safeToShare); until then, the TaskNotes node displays its gated state and outputs its empty shape. A rejected token shows "Token rejected. Paste the plugin's API token.", and an unreachable address shows an error stating that TaskNotes cannot be reached.

## The TaskNotes node

The TaskNotes node reads three endpoints selected through a mode picker on the card ([[B11]] maximalMerge). Switching the mode swaps the node's sockets and prunes any cables connected to departing sockets first ([[input-cable-pruning]]).

| Pick | Inputs | Output | Output before first read |
|---|---|---|---|
| Tasks | none | `tasks`, a Cube | A Cube with one empty `title` column |
| Calendar | `from`, `to` (dates) | `events`, a Frame | A Frame with the four event columns and no rows |
| Stats | none | `stats`, a Frame | A Frame with the five status rows and blank counts |

### Tasks

In Tasks mode, the TaskNotes node fetches results 200 tasks at a time until the API reports no remaining pages, then outputs a single Cube containing one row per task with the following columns in order:

| Column | Type | Source in API response |
|---|---|---|
| `path` | text | `path`, falling back to `id` |
| `title` | text | `title` |
| `status` | text | `status` |
| `priority` | text | `priority` |
| `due` | date | `due` |
| `scheduled` | date | `scheduled` |
| `completed` | date | `completedDate` |
| `timeEstimate` | number | `timeEstimate`, in minutes |
| `trackedMinutes` | number | `totalTrackedTime`, falling back to the sum of the time entries' minutes |
| `archived` | TRUE/FALSE | `archived` |
| `projects` | list of text | `projects`, each reduced to its note name |
| `contexts` | list of text | `contexts` |
| `tags` | list of text | `tags` |
| `blockedBy` | list of text | `blockedBy`, each reduced to the blocking note's name |
| `timeEntries` | nested Frame | `timeEntries`: Start, End, Minutes, Description |
| `complete_instances` | nested Frame | `complete_instances`: one Date column with a row per completed day of a recurring task |
| `created` | date | `dateCreated` |
| `modified` | date | `dateModified` |

- **User fields:** After the built-in columns, the TaskNotes node appends one column per user-defined field in order of first appearance down the tasks. User fields include every key under `customProperties` plus any top-level key omitted from the table above and not among the plugin's bookkeeping keys (recurrence, reminders, calendar IDs, and similar metadata), ensuring fields added by future plugin versions are preserved. Text starting like an ISO date parses as a date, lists remain lists, and any other object is serialized as JSON text.
- **Note names:** When reducing a link or path to a note name, the parser extracts the text inside `[[ ]]`, before any `|` alias or `#` heading, after the final `/`, and without `.md` (for example, `[[Projects/Kitchen.md|the kitchen]]` becomes `Kitchen`).
- **Time entry minutes:** Each time entry's Minutes value is its End timestamp minus its Start timestamp rounded to the nearest minute, falling back to the entry's own `duration` field when timestamps are unavailable.
- **Dates:** All dates represent local wall-clock time ([[C44]] dateSerials). A date without a time represents that calendar day, a timestamp without a time zone keeps the written time as local, and a timestamp with a time zone (`Z` or `+02:00`) converts to the local machine's clock at that instant. An invalid calendar date such as `2026-02-30` becomes blank (with or without a time) rather than rolling into the next month.

### Calendar

In Calendar mode, the TaskNotes node queries events between the start of `from` and the end of `to`, swapping the two bounds when `from` is later than `to`. When unwired, `from` defaults to one year before today and `to` defaults to one year ahead. If a wired date input is blank, the TaskNotes node remains idle and outputs an empty Frame without querying the API. The output is a Frame with columns `Title`, `Start`, `End`, and `Source` (the calendar or subscription that supplied the event).

### Stats

In Stats mode, the TaskNotes node outputs a Frame with `Status` and `Count` columns containing five rows: Total, Completed, Active, Overdue, and Archived. Any count omitted by the API appears as blank.

## The Write Tasks node

The Write Tasks node accepts rows on `tasks` (a Cube; an incoming Frame object widens to a Cube) and optional column names on `keys`, and outputs `plan`, a Frame showing what Run will execute. Computing the plan performs no network requests; only Preview reads from the API, and only Run writes to it.

```mermaid
flowchart TD
    row["one input row"] --> p{"a path?"}
    p -->|yes| f{"any field to send?"}
    f -->|yes| upd["update that task"]
    f -->|no| skip["skip"]
    p -->|no| t{"a title?"}
    t -->|yes| cr["create a task"]
    t -->|no| skip
```

- **Sendable fields:** Only `title`, `details`, `status`, `priority`, `due`, `scheduled`, `tags`, `contexts`, `projects`, `recurrence`, `recurrence_anchor`, `timeEstimate`, and `blockedBy` can be sent. Columns with other names are ignored, and `path` only identifies which existing task to update.
- **Keys filtering:** The `keys` input restricts writes to the named columns. When `keys` is blank, the Write Tasks node sends every sendable column present in `tasks`.
- **Omitted cells:** Blank cells are never sent so they cannot clear existing fields on a task. Nested tables and unreadable dates are also omitted.
- **Field serialization:** `due` and `scheduled` serialize as `YYYY-MM-DD` (appending `THH:mm` when the date includes a time); `tags`, `contexts`, and `projects` serialize as lists (preserving list cells as-is and splitting text on commas and semicolons); `blockedBy` serializes as finish-to-start links to the named notes; `timeEstimate` serializes as a number; and all other fields serialize as text.
- **Plan Frame:** The `plan` output contains one row per input row with columns `path`, `title`, `action` (`create`, `update`, or `skip`), and `fields` (the column names to be sent).
- **Preview:** Clicking Preview fetches each task targeted for an update and compares the outgoing fields against what the task currently stores. Rows with nothing to change are marked `unchanged` and tasks that cannot be fetched are marked `unreadable` in the `plan` Frame's `action` column, causing Run to skip both. Preview marks persist until a different object arrives on `tasks`.
- **Run:** The Write Tasks node writes only when armed, and it loads disarmed in every document because the arm state is never saved ([[B18]] safeToShare). Run refuses without contacting the network (displaying the reason on the card) when the node is disarmed, when the `tasks` input object is an error, when there are no rows to write, or while the TaskNotes node is displaying demo data (ensuring demo paths never reach a real server). Otherwise, Run settles the graph pass first so written rows reflect current values ([[compute-pass]]), creates each `create` row and updates each `update` row in order, continues past individual row failures, and reports the counts of created, updated, and failed rows alongside the first three failure reasons.

Tests:

- `taskNotesApi.test.ts` verifies the three endpoint addresses and bearer authorization header; date and timestamp serial conversion (zone-less as local, zoned converted to local clock, invalid calendar days as blank); link and path reduction to note names; response envelope unwrapping and error propagation; full task record conversion (lists, nested time entries with computed minutes, completed instances, user fields); `totalTrackedTime` precedence over summed minutes; unknown top-level keys preserved as user fields; pagination; Cube column ordering; and events and stats parsing.
- `taskNotesWrite.test.ts` verifies per-field serialization and omitted cell types; row routing (rows with a path update, rows without a path create from title, rows with no sendable fields skip); `keys` filtering and `path` exclusion; the `plan` Frame and Preview's `unchanged`/`unreadable` marks; update and create endpoint URLs; and safety guards (the Write Tasks node loads disarmed, refuses to run when disarmed or empty without touching the network, and refuses Preview and Run during demo mode).
