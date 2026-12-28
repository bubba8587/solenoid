---
aliases: ["Vault Read"]
tags: [spec, integrations]
---
<!-- [[B2]] -->
<!-- [[B1]] obsidianBet, [[C67]] mdbaseCeiling, [[C44]] dateSerials, [[C58]] tableInputRawText, [[D62]] demoVaultResolution -->

# Spec: Vault Read

Serves [[B1]] obsidianBet. **Vault Read** is the process behind the Vault Folder node: it scans a folder in an Obsidian vault and outputs a single Cube with one row per note and one column per file field or property. [[vault-bridge]] lists its neighboring nodes and processes; fetching, caching, and refresh behavior follow [[live-connections]].

- **Files:** Cube assembly lives in `vaultCube.ts` (`notesToCube`), body extraction in `noteBody.ts`, daily-notes configuration parsing in `dailyNotesConfig.ts`, and the Vault Folder node in `nodes/connection.ts`.

```mermaid
flowchart TD
    folder["the folder, under the vault"] --> list["list every .md note,<br>six folders deep, hidden ones skipped"]
    list --> filter["keep the names the Filter matches"]
    filter --> read["read each note: text, created, modified"]
    read --> fm["split frontmatter from body"]
    fm --> file["the file columns"]
    fm --> props["one column per frontmatter key"]
    types["the vault's declared types:<br>mdbase, types.json, the plugin's picks"] --> props
    file --> cube["one Cube, a row per note"]
    props --> cube
```

## Which notes are read

- **Vault resolution:** The target vault follows [[D62]] demoVaultResolution: a forced demo takes precedence, then the vault configured in Settings, and finally the demo vault when enabled. If no vault is available, the Vault Folder node outputs nothing and shows no error. The demo vault is a small read-only collection of real notes, tasks, and tables shipped with the app so Obsidian nodes work on the web and before a local vault is configured ([[live-connections#The demo vault]]).
- **Folder path:** The folder comes from the Vault Folder node's Folder field or the text cabled into its Folder socket, evaluated relative to the vault root with leading and trailing slashes stripped. A blank folder scans the entire vault. A folder resolving outside the vault is rejected with `"<folder>" is not inside the vault`.
- **File discovery:** Vault Read discovers every `.md` file under the folder up to six directories deep, skipping hidden files and directories (names starting with a dot, such as `.obsidian` and `.trash`) and any `_types` directory (which stores mdbase collection type definitions rather than notes).
- **Filename filter:** The Filter field keeps notes whose full filename including `.md` matches a case-insensitive wildcard pattern, where `*` matches any run of characters and `?` matches a single character. For example, `2026-*` matches `2026-03-01.md`, while `2026-03-01` alone matches nothing. A blank Filter keeps every note.
- **Row order:** Notes are sorted alphabetically by path using `localeCompare` (the host machine's locale, rather than [[C59]] byteStringOrder code-point order), placing date-named daily notes in chronological order from oldest to newest.
- **Concurrent edits:** If a note is renamed or deleted between directory listing and file reading, Vault Read omits it without raising an error.
- **Environments:** Vault Read runs in the desktop app, against the demo vault, and in the headless runner when invoked with `--vault <path>`. On the web with a real vault path configured, the Vault Folder node displays "Reading a vault is available in the desktop app only".

## The file columns

Every Cube produced by the Vault Folder node starts with the same eleven file columns in the following order, regardless of note contents:

| Column | Type | Contents |
|---|---|---|
| `path` | text | Note path relative to the vault root, using forward slashes and including `.md` |
| `name` | text | Filename without its extension |
| `folder` | text | Path without the filename; blank for notes at the vault root |
| `ext` | text | File extension including the dot (`.md`) |
| `size` | number | Note length in UTF-8 bytes |
| `created` | date | File creation timestamp in UTC; blank when the file system does not report it |
| `modified` | date | File last-modified timestamp in UTC; blank when the file system does not report it |
| `tags` | list of text | Frontmatter `tags` followed by every inline `#tag` in the body, deduplicated and without the `#` |
| `links` | list of text | Target of every `[[wikilink]]` in frontmatter and body, deduplicated in reading order; aliases (`\|shown`) and headings (`#Heading`) are stripped, and embed targets are included |
| `embeds` | list of text | Target of every `![[embed]]`, extracted with the same rules as `links` |
| `date` | date | Calendar day parsed from the filename using the active name format; blank when the filename does not match |

- **Optional body columns:** Checking **Body** under "From each note" adds a twelfth column, `note-body`, containing the note's text after its frontmatter. Checking **Tasks** or **Tables** appends `note-tasks` and `note-tables` after `note-body` ([[#The body as data]]).
- **Inline tags:** Vault Read parses inline tags using Obsidian's rules: letters, digits, `_`, `-`, and `/` following a `#` at the start of a line or after a space. All-digit tokens (such as `#1`) are ignored, and tags inside code fences or inline code spans are skipped.
- **Filename date format:** The name format extracts the `date` column from each filename using tokens `YYYY`, `YY`, `MM`, `M`, `DD`, `D`, `HH`, `mm`, and `ss`, matching all other characters literally. A format set on the Vault Folder node takes precedence. When left blank, a folder matching the vault's daily-notes folder (from `.obsidian/daily-notes.json`, the core Daily notes plugin's configuration) inherits that plugin's format (defaulting to `YYYY-MM-DD` when unspecified); any other folder uses no format and leaves `date` blank. A filename must match the format in full and specify a year, month, and day—for example, `2026-03` under `YYYY-MM` produces a blank cell because a month alone is not a calendar day ([[C44]] dateSerials).

## The property columns

Following the file columns, the Vault Folder node appends one column per frontmatter key in order of first appearance down the rows. Notes without a given key receive a blank cell in that column.

- **Built-in name collisions:** Frontmatter keys that share a name with a file column never create a duplicate column. Frontmatter `tags` merges into the `tags` file column. Frontmatter keys named `path`, `name`, `folder`, `ext`, `size`, `created`, `modified`, `links`, `embeds`, `date`, `note-body`, `note-tasks`, `note-tables`, or `backlinks` are ignored so the file columns keep their own values; as a result, a note's own `date: 2026-03-04` property does not enter the Cube. This behavior is an open gap (`docs/needs-author.md` § Answer, Obsidian and TaskNotes) with no test pinning it.

Each property column's shape and data type come from the first source in this order that declares the key:

1. **mdbase schema ([[C67]] mdbaseCeiling):** A folder containing `mdbase.yaml` defines a collection whose types live in its `_types` subfolder. Each note uses the nearest collection at or above it inside the scanned folder and selects the type whose path pattern matches the note. The first note down the rows whose type declares the key determines the entire column.
2. **Obsidian property types:** Vault-wide declarations in `.obsidian/types.json` at the vault root.
3. **Value inference:** When no schema declares the key, Vault Read infers the column shape from present values: rows of records anywhere produce a column of nested Cubes; otherwise a list of lists produces a column of tables (matrices); otherwise a list produces a column of lists; otherwise the column holds scalar values. The element type is the single type shared by all present values (number, text, TRUE/FALSE, or date), falling back to text when types differ. Text formatted as an ISO date-time infers as a date.

For nested Cubes, saved column-type picks from the Solenoid Properties plugin further type the inner columns ([[obsidian-plugin#The app reads the picks]]).

- **Shape coercion:** Vault Read conforms every cell to its column's shape. In a list column, a single value wraps into a one-item list; in a scalar column, a list yields its first element; in a table column, a flat list becomes a single row; and in a nested Cube column, any value that is not a list of records becomes blank.
- **Cell parsing:** Each cell parses under its column's type using the same rules as typed text in a Frame cell ([[C58]] tableInputRawText): text that fails to parse becomes `NaN` rather than blank so invalid values remain visible. Under a text type, numbers and booleans convert to text, and dates remain the ISO text written in the note rather than serial numbers ([[obsidian-plugin#What Solenoid reads back]]).

## The body as data

Beyond frontmatter properties, the Vault Folder node's "From each note" section provides three checkboxes (each off by default) that extract structured data from the Markdown body: checklists, pipe tables, and `key:: value` inline fields. All three extractors skip content inside code fences and treat lines inside blockquotes or callouts as if their leading `>` markers were removed. Extraction lives in `noteBody.ts`. The Import Obsidian Note node provides the same checklists and pipe tables for a single note on its `note-tasks` and `note-tables` outputs ([[reports-and-notes#Frontmatter becomes output sockets]]).

```mermaid
flowchart LR
    body["a note's body"] --> t["Tasks: every checklist item"] --> ct["note-tasks: a nested table, a row per item"]
    body --> b["Tables: every pipe table"] --> cb["note-tables: one nested table, the rows stacked"]
    body --> f["Fields: every key:: value"] --> cf["a property column per key"]
    ct --> un["an Unnest node: a row per task or table row, across the folder"]
    cb --> un
```

### Tasks

Enabling **Tasks** adds the `note-tasks` column. Each note's cell holds a nested Cube with one row per checklist item in document order, or blank if the note contains no checklists. A checklist item is any list item (`-`, `*`, `+`, or numbered) at any indentation whose text begins with a single character inside square brackets.

| Column | Type | Contents |
|---|---|---|
| `task` | text | Item text with dates, priority, and other Tasks plugin fields removed; inline tags remain |
| `done` | TRUE/FALSE | `TRUE` when the brackets contain `x` or `X` |
| `taskStatus` | text | Bracket character when it is neither a space nor `x`/`X` (such as `/` for in progress or `-` for canceled); blank otherwise |
| `taskDue` | date | Date following `📅` or inside `[due:: 2026-09-12]` |
| `taskScheduled` | date | Date following `⏳` or inside `[scheduled:: …]` |
| `taskCompleted` | date | Date following `✅` or inside `[completion:: …]` |
| `taskPriority` | text | `highest`, `high`, `medium`, `low`, or `lowest` for `🔺 ⏫ 🔼 🔽 ⏬`, or the word inside `[priority:: …]` |
| `taskTags` | list of text | The item's own `#tags`, without the `#` |
| `heading` | text | Nearest heading above the item |
| `line` | number | 1-based line number of the item in the note file |

- **Write-back and field formats:** The `line` and `done` columns supply what Write to Obsidian's Tasks target needs to toggle checklist items back in their source notes ([[reports-and-notes#Write to Obsidian]]). Emoji fields follow the Tasks plugin format and bracketed fields follow Dataview syntax (which may also use round parentheses).
- **Removed markers and prefixed names:** Other Tasks plugin markers—start (`🛫`), created (`➕`), canceled (`❌`), recurrence (`🔁`), ID (`🆔`), depends on (`⛔`), and on completion (`🏁`)—are stripped along with their values from `task` and are not kept as columns. The four columns that commonly collide with project-note properties (`taskStatus`, `taskDue`, `taskPriority`, and `taskTags`) carry the `task` prefix so a task's fields and its note's own properties remain distinct after an Unnest node.

### Tables

- **Output and syntax:** Enabling **Tables** adds the `note-tables` column, holding one nested Frame per note (or blank when a note contains no pipe tables). A Markdown pipe table consists of a header row containing at least one `|`, a separator row of dashes matching the header's cell count, and every subsequent line containing `|` up to the first blank line. Outer pipes are optional, and pipes escaped as `\|`, placed inside inline code spans, or used inside `[[link|alias]]` wikilinks stay inside their cell text. Rows with fewer cells than the header are padded with blanks, and extra cells past the header are dropped.
- **Stacking and column typing:** When a note has multiple pipe tables, Vault Read stacks their rows into one nested Frame containing every header across all tables, filling missing columns with blanks just as [[live-connections#A folder as one table]] combines files. Each column infers its data type from its cells using the same rules as imported files (so `1,250.50` parses as the number `1250.5`). A leading `heading` column records the nearest heading above each table to distinguish rows from different tables; if any table in the note already defines its own `heading` column, Vault Read keeps that column instead of adding another.

### Fields

- **Recognized syntax:** Enabling **Fields** parses Dataview inline fields into property columns alongside frontmatter keys, typed by the same rules in [[#The property columns]]. Vault Read recognizes two forms: full-line `Key:: value` fields (optionally after a list marker, with the key optionally wrapped in bold or italic marks) and inline `[key:: value]` or `(key:: value)` fields anywhere on a line. In a full-line field, `::` must be followed by a space or end of line so prose tokens such as `std::vector` are not treated as fields.
- **Values and precedence:** Inline values parse as numbers, `TRUE` or `FALSE`, ISO dates, double-quoted text (with quotes removed), or plain text otherwise. Keys written more than once in a note combine into a list. Keys with empty values are skipped, inline fields inside checklist items belong to the task rather than note properties, and frontmatter always takes precedence when a key appears in both frontmatter and the body.

Tests: `noteBody.test.ts` verifies checklist item text, completion marks, headings, and line numbers (including items inside callouts and at nested indents, while skipping code fences and plain list items); emoji and bracketed date/priority parsing and stripping; nested column names; pipe-table parsing with pipes preserved inside links, code spans, and escapes; multi-table stacking, type inference, heading preservation, and custom `heading` columns; both inline field forms, every value type, and repeated keys as lists; and Vault Folder Cube integration (unchanged until checked, `note-tasks` and `note-tables` appended after file columns and blank when absent, inline field columns added, and frontmatter precedence preserved).

## Backlinks

- **Column and vault-wide scan:** Enabling **Backlinks** (the last checkbox under "From each note") appends the `backlinks` column after `note-tables`. For each note, the cell holds a deduplicated, alphabetically sorted list of paths for all notes that link to it, excluding self-links. Because linkers can reside anywhere in the vault rather than only inside the scanned folder, enabling Backlinks reads every note in the vault on each refresh. Any `[[wikilink]]` or `![[embed]]` in a note's frontmatter or body counts as a link, matching the targets listed in `links`.
- **Link resolution:** Vault Read resolves each link target using Obsidian's rules (`resolveLink`): an exact path match wins first; otherwise, candidate notes whose filename equals the target or whose path ends with it are ranked by shallowest folder depth, breaking ties alphabetically. Matching is case-insensitive and ignores a trailing `.md`. Targets matching no note resolve to nothing.
- **Path format:** Backlink paths use the same vault-relative format as the `path` column, enabling a Join on `path` to pull in properties from linking notes and `LINKNAME` to extract their display names.

Tests: `noteBody.test.ts` verifies link resolution by exact path, by filename, by shallowest depth among duplicate names, case-insensitively, and to nothing when unresolved; deduplicated linkers listed in path order from frontmatter and body with self-links excluded; and `backlinks` included only when enabled.

## Coming back to the app

A Vault Folder reads its notes again when one has been changed, added or removed since, without a press of Refresh: when the window comes back to the front, and after Write to Obsidian or a World's Put in Vault has written (`vaultReturn.ts`). It asks the disk when each note was last changed and reads only if something moved. A card with an Auto-refresh time keeps to that instead, and a graph is never recalculated for a vault that didn't change.

## What the Vault Folder node keeps

- **Memory-only storage:** The Vault Folder node holds its Cube in memory only and never saves it into the project file, ensuring shared documents carry no private note text; reopening the document reads the vault again.
- **Stale-read cancellation:** Any read superseded by a newer one (triggered by changing the folder, Filter, name format, "From each note" checkboxes, or vault setting while it runs) is discarded so a slow read never overwrites fresh results.
- **Failure handling:** A failed read clears the Cube and displays the error on the Vault Folder card.
- **Refresh triggers:** Notes edited in Obsidian do not update the Cube until the Vault Folder node refreshes—via its Refresh button, its "refresh every N minutes" interval, reopening the document, or, with no interval set, coming back to the app or writing notes from it ([[#Coming back to the app]]).

Tests:

- `vaultCube.test.ts` verifies that file columns precede frontmatter keys in first-seen order; `tags` merges frontmatter and inline tags without duplicates; `links` collects wikilinks from body and frontmatter; inline tags ignore all-digit tokens, code fences, and code spans; filenames parse under daily-notes and custom formats with incomplete dates left blank; mdbase and `types.json` declarations override inference; inferred columns fall back to text when mixed across rows; lists, record lists, and lists of lists map to list cells, nested Cubes, and tables; unparseable text becomes `NaN`; and dates under a text type keep their written ISO text.
- `demoVault.test.ts` verifies that the demo vault is read through the same file interfaces as a local vault and refuses every write operation.
