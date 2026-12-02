<!-- [[A1]] visualGraphCalculator, [[components#The design system]] (DESIGN.md § Voice) -->
# Notes

Design choices, current limits, and how Solenoid evaluates graphs.

## Useful details

- **Edits commit on Enter or blur**, matching spreadsheet cells. The graph does not recompute mid-edit, and Escape reverts the field.
- **Grid snap** aligns dropped nodes to the dot grid when enabled in the top bar.
- **Format propagation** carries a Format Controller's display format backward and forward through pass-through nodes such as Display, so one Format Controller can format an entire readout chain.
- **Cube cells can hold full tables**, which open for inspection in place.
- **Dates default to `DD-MMM-YYYY`**. ISO and other styles are available on any Format Controller attached to a date socket.

## Current limits

- **Lambdas do not recurse.**
- **Local images persist on desktop**, saved beside the document; in the browser, attached local files last for the current session only. Pasted image URLs persist in both.
- **The desktop app is still evolving.** Desktop adds local file access, Excel/Parquet reading, Obsidian vault integration, and unrestricted web fetches without browser CORS limits.

## Performance

- Both the browser and desktop apps run the same Rust/WebAssembly calculation engine for arithmetic, formulas, and table operations. Very large datasets remain subject to available memory.
- Cables always render as full curves, even during drags.

## Design principles

- **Familiar to spreadsheet users.** Function names, error codes, and table operations follow Excel and Power Query conventions, with inline documentation in tooltips, the Socket Legend, and this reference.
- **Type errors surface early.** Typed sockets reject incompatible families and shapes immediately instead of letting a bad input silently corrupt downstream totals.
- **Controls stay discoverable.** Core operations live in visible panels and menus rather than hidden shortcuts.

## How it works

Every document is a dependency graph. When an input changes, only downstream nodes recompute, and shared intermediate results evaluate once per pass. The same application runs in the browser with zero install and on desktop with direct local file and Obsidian vault access.
