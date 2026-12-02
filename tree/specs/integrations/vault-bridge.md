---
aliases: ["VaultBridge"]
tags: [spec, integrations]
---
<!-- [[B1]] -->
<!-- [[B1]] obsidianBet, [[B18]] safeToShare, [[D62]] demoVaultResolution -->

# Spec: VaultBridge

Serves [[B1]] obsidianBet. **VaultBridge** encompasses every mechanism that crosses between a Solenoid document and an Obsidian vault. Its graph nodes are the **VaultBridge Nodes**, and the underlying processes behind them (which are not graph items) are the **VaultBridgeFx** (where an Fx is a process, as in [[group-expand-push#LayoutFx]]). This spec lists each member and routes it to its governing spec.

```mermaid
flowchart LR
    vault[("an Obsidian vault")]
    subgraph fx["VaultBridgeFx"]
        vr["Vault Read"]
        nr["Note Read"]
        tr["Type Read-Back"]
        nw["Note Write"]
        pp["Property Patch"]
        tn["TaskNotes API"]
    end
    subgraph nodes["VaultBridge Nodes"]
        vf["Vault Folder"]
        io["Import Obsidian Note"]
        tk["TaskNotes"]
        wo["Write to Obsidian"]
        wt["Write Tasks"]
    end
    vault --> vr --> vf
    vault --> nr --> io
    vault --> tr
    tr --> vf
    tr --> io
    vault --> tn
    tn --> tk
    wo --> nw --> vault
    wo --> pp --> vault
    wt --> tn
```

## VaultBridge Nodes

| Node | Direction | Its Fx | Governed by |
|---|---|---|---|
| Vault Folder | Reads a vault folder as a single Cube with one row per note | Vault Read, Type Read-Back | [[vault-read]] (the Cube), [[live-connections]] (fetch and cache) |
| Import Obsidian Note | Reads a single note as a read-only Note | Note Read, Type Read-Back | [[reports-and-notes#Notes]], [[obsidian-plugin#What Solenoid reads back]] |
| TaskNotes | Reads tasks, tracked time, recurring instances, calendar events, and stats | TaskNotes API | [[tasknotes#The TaskNotes node]], [[live-connections]] (fetch and cache) |
| Write to Obsidian | Writes a Note, a Report, or a Cube of rows, or toggles checklist items | Note Write, Property Patch, Task Mark | [[reports-and-notes#Write to Obsidian]] |
| Write Tasks | Creates or updates TaskNotes tasks from input rows | TaskNotes API | [[tasknotes#The Write Tasks node]] |

Note and Report nodes are document nodes rather than VaultBridge Nodes; they write to a vault through Write to Obsidian. On the Obsidian side, the Solenoid Properties plugin forms the opposite end of the bridge ([[obsidian-plugin]]).

## VaultBridgeFx

| Fx | What it does | Code | Governed by |
|---|---|---|---|
| **Vault Read** | Lists a folder's notes and builds a Cube containing file columns, frontmatter keys, inline tags, and daily-note dates parsed from filenames | `vaultCube.ts`, `dailyNotesConfig.ts`, the Vault Folder node in `nodes/connection.ts` | [[vault-read]] |
| **Note Read** | Reads a single note's frontmatter and Markdown body | `noteFrontmatter.ts`, `obsidianMarkdown.ts`, `nodes/obsidian.ts` | [[reports-and-notes#Frontmatter becomes output sockets]] |
| **Type Read-Back** | Reads the column types a vault declares from `.obsidian/types.json`, an mdbase schema, and the plugin's saved picks | `obsidianTypes.ts`, `mdbaseTypes.ts`, `vaultTypes.ts`, `pluginColumnTypes.ts`, `pluginDataPath.ts` | [[obsidian-plugin#What Solenoid reads back]], [[obsidian-plugin#The app reads the picks]] |
| **Note Write** | Exports a document as Obsidian-rendered Markdown with images saved as assets, writing one note per page | `obsidianWrite.ts` (`writeDocumentToVault`) | [[reports-and-notes#Write to Obsidian]] |
| **Property Patch** | Updates only the targeted frontmatter keys in an existing note ([[#What every VaultBridgeFx holds to]]) | `frontmatterPatch.ts` | [[reports-and-notes#Write to Obsidian]] |
| **Task Mark** | Updates a checklist item's single mark character in a note's body without modifying surrounding text ([[#What every VaultBridgeFx holds to]]) | `noteBody.ts` (`planTaskMark`, `setTaskMarks`) | [[reports-and-notes#Write to Obsidian]] |
| **TaskNotes API** | Communicates with the TaskNotes plugin's local HTTP API for reads and writes | `taskNotesApi.ts`, `nodes/taskNotes.ts` | [[tasknotes]] |

- **New property types:** When Write to Obsidian adds a property that the vault has not typed yet, it registers the matching Solenoid Properties type for lists, matrices, Frames, Cubes, and complex numbers, while plain numbers, text, dates, and booleans use Obsidian's native types (`docs/node-coverage.md` § Write to Obsidian, Properties target). This registration assumes the Solenoid Properties plugin is installed; in a vault without the plugin, Solenoid types appear as unknown. Obsidian's built-in tags, aliases, and cssclasses properties are never retyped.
- **Note links and demo fallback:** `obsidianLinks.ts` builds the `obsidian://` links that nodes use to open notes in Obsidian. When no vault is configured (for example, on the web) and "Use demo vault" is enabled, reads fall back to the read-only demo vault (`getVaultRoot`); the demo vault never appears alongside a configured vault ([[live-connections#The demo vault]], [[D62]] demoVaultResolution).

## What every VaultBridgeFx holds to

- **Writes require an explicit Run:** Write to Obsidian and Write Tasks always load disarmed and never write automatically ([[B18]] safeToShare), and every write operation refuses to target the demo vault.
- **Paths stay inside the vault:** Write operations strip empty, `.`, and `..` path segments, and the Vault Folder node rejects any folder path that resolves outside the vault.
- **Writes modify only their targets:** When Solenoid updates a note's properties or a checklist item's mark, it edits only the targeted bytes, preserves every other character verbatim, and formats output in Obsidian's YAML style.

Tests:

- `taskNotesWrite.test.ts` verifies that the Write Tasks node loads disarmed, refuses to run when disarmed or when there is nothing to write without contacting the network, and refuses Preview and Run while the TaskNotes node displays demo data so demo paths never reach a real server.
- `catalogRegistry.test.ts` verifies that no node persists an `enabled` arm flag and that no node constructs armed.
- `demoVault.test.ts` verifies that the demo vault is read-only and that every write operation throws an error.
