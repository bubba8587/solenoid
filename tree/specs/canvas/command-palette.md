---
aliases: ["Command Palette"]
tags: [spec, canvas]
---
<!-- [[A1]] -->
<!-- [[A1]] visualGraphCalculator, [[B13]] aiInScope, [[B19]] spreadsheetHabits -->

# Spec: Command Palette

Serves [[A1]] visualGraphCalculator and, in AI mode, [[B13]] aiInScope. This spec defines what commands appear in the Command Palette, how search and keyboard focus work in modal and docked modes, and how AI mode proposes and applies whole-document rewrites.

- **Files:** The UI lives in `CommandPalette.tsx`, menu command assembly and synthetic key dispatch in `menuModel.ts` (`buildMenus`, `fireMenuKey`), and AI mode in `aiService.ts`, `aiGrounding.ts`, `aiDemo.ts`, and `aiKey.ts`.
- **Overview:** The Command Palette exposes every enabled menubar action in a searchable list alongside canvas and selection commands that have no menubar entry. It opens as a modal overlay by default, or remains docked as a bar on desktop when `commandPaletteAlwaysOn` is enabled.

## What it lists

- **Enabled menubar items (`buildMenus`):** Every enabled menubar action is included automatically, so new menu entries appear in the palette without duplicate registration.
- **Canvas operations without a menu entry:** The palette lists Isolate selection (S, shown only when `ISOLATE_ON` is enabled, which is currently off), Pin or unpin selection (P), Go to next input (I), Go to next output (O) and Expand or collapse groups (E). Like Tidy (T) and Cleanup (C) from the menus, the palette dispatches these commands as synthetic keyboard events via `fireMenuKey` so the canvas keyboard handler enforces all normal gates (for example, refusing Tidy on a locked canvas):
  - The synthetic keydown fires on `document`—where React Flow's Delete listener attaches—and bubbles to the canvas keyboard handler on `window`.
  - The keyup is dispatched one task later so React Flow's key-tracking state does not leave the key stuck pressed and break subsequent Ctrl-click multi-selection.
- **Selection layout commands:** The palette includes all six alignments (labeled by their visual result, so "Align center (vertical)" runs `center-h` to stack cards in a column), both distributions, and Collapse and Expand selection.
- **Excluded items:** Settings are excluded because they belong in the Settings dialog, and node types are excluded because the Add menu is the single place to browse the node catalog.
- **Tests:** `fireMenuKey.test.ts` verifies that synthetic key presses fire keydown on `document` and release a task later, and that menu Tidy and Cleanup dispatch T and C.

## Searching and running

- **Empty query preview:** When the search box is empty, the modal displays 8 preview commands, starting with up to 3 recently executed commands (`commandRecents`, tracked by label and badged "recent"). A docked bar hides its dropdown list until focused.
- **Scoring:** Non-empty queries score command labels with `fieldScore` and show the top 20 matches.
- **Safe selection default:** No row is highlighted until text is typed, at which point the top match becomes active; pressing Enter on an empty query never fires an unintended command.
- **Execution order:** Running a command records it in recents and closes the palette before executing the action, because an open palette owns keyboard input ([[react-flow-surface-contract]] gate 4) and would block the command's own synthetic key. In docked mode, the input clears and regains focus after running.
- **Focus and Escape:** Escape closes the modal, or clears and blurs the docked bar. The modal focuses its input on open, whereas the docked bar never steals focus on mount; pressing the palette hotkey (`paletteStore`) focuses the docked bar instead.

## AI mode

When an AI API key is stored, a sparkle button switches the palette into AI mode ([[B13]] aiInScope). Mode state is scoped to the active palette session, so reopening the modal resets to command mode, and clearing the stored key returns immediately to command mode.

1. **Prompt submission:** The command result list is hidden, and pressing Enter submits the prompt together with the current document's text form, one turn at a time.
2. **Response types:** Replies are an answer, an error, or a proposed edit. An edit displays a line diff, any validation warnings, and Cancel / Apply buttons; an empty diff displays "The document already matches that request."
3. **Applying an edit:** Clicking Apply loads the rewritten text form through `loadGraph` (the same path used when opening a file) and animates in only the newly added nodes (`revealAddedNodes`). If loading fails, the palette reports "The rewrite failed to load. The document is unchanged."
4. **Escape handling:** Pressing Escape dismisses a displayed AI result first, and a second Escape closes the palette.

- **The rewrite pipeline ([[B13]] aiInScope):**
  - **Whole-document rewrite:** Every edit is emitted by the model as a complete replacement text form inside a fenced code block and checked by the strict validator, with no separate patch-operation layer. A reply without a fence is treated as an answer, a refusal is shown as an error, and a legal graph cycle is preserved on the edit as a warning.
  - **Document isolation:** Nothing inside `aiService.ts` mutates the live document; validated rewrites reach only the approval diff UI.
  - **Canonical diffs:** Rewrites pass through the text-form writer before diffing so the diff reflects only semantic changes.
  - **Automated repair:** Each repair round sends validator diagnostics back to the model; once the repair budget is exhausted, the response becomes an error listing the remaining issues.
  - **Missing key check:** Submitting without a stored key returns an error before issuing any network request.
  - **Demo transport:** Setting the key to `demo` swaps only the transport layer while running real validation, repair, and canonicalization. The demo model's staged workflow (adding data, then totals, then a chart) produces validator-clean, wired, well-placed graphs that compute accurate results, places additions to the right of existing document content without disturbing it, and responds to questions with a document summary instead of an edit.
- **Result surface styling:** The AI result container stays visually neutral; the accent color highlights only the input's rerouted Enter action, not the output area.
- **Provider, grounding, and feature flag ([[B13]] aiInScope):**
  - The AI service targets Anthropic (`aiService.ts`).
  - System grounding is generated dynamically from `nodeCatalog.ts` and live node classes in `aiGrounding.ts` rather than maintained by hand ([[engineering#One declaration per fact]]), down to each table input's example columns (`frameHints`), and is built once per session so the system prompt remains byte-identical across turns for prompt caching.
  - The entire AI feature is gated by `AI_ENABLED` in `aiKey.ts` (currently off). While off, the sparkle toggle, Settings section, and What's New slide are hidden even if a key is stored; enabling the flag restores all three surfaces. When enabled, `aiConnected` is true if and only if a provider key is stored, eliminating any separate toggle that could drift from key presence.
- **Tests:**
  - `aiService.test.ts` exercises a fake transport against the real validator for missing keys, answers, canonicalized edits, repair rounds, exhausted repair budgets, refusals, and cycle warnings.
  - `aiDemo.test.ts` verifies the staged build (validator-clean and numerically accurate at each stage), preservation of existing document content, question answering, and full pipeline execution under the demo key.
  - `aiKey.test.ts` verifies that disabling `AI_ENABLED` reports the palette as disconnected regardless of stored keys.
