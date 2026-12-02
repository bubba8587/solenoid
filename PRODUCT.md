# Product

## Register

product

## Users

People who know Excel and want to build the same kinds of calculations as a visual graph instead of a grid of cells. They are analysts, modelers, and tinkerers who reach for Solenoid when hidden spreadsheet formulas become hard to follow and they want to see the full structure of a model as connected cards. They work in a focused, exploratory loop: building or debugging one model at a time, tweaking inputs, and watching results update.

## Product Purpose

Solenoid is a node-graph alternative to Excel for data tables. Each node performs one operation; cables carry typed values (scalars, lists, tables, Frames, and Cubes) between them, and the graph recomputes as inputs change so every step of a calculation remains visible and editable on the canvas. Unit awareness is a core feature: values carry real units, the Format Controller propagates them, and conversion is explicit. Success is an Excel user building a working, accurate graph without needing outside documentation.

## Brand Personality

Precise, calm, and trustworthy. Solenoid feels like an engineering instrument: restrained, legible, and free of visual clutter. Its voice is plain and direct rather than promotional. Every control earns its space and stays out of the way of the graph.

## Anti-references

- Generic SaaS / AI-startup look: no purple gradients, hero-metric cards, glassmorphism, or rounded-everything dashboard templates.
- Childish or playful no-code: no Scratch-like bubbly blocks or toy-like shapes. This is a serious computation tool.
- Skeuomorphic or cluttered chrome: no faux-3D bevels, shadow overload, or busy toolbars competing with the graph for attention.

## Design Principles

- **Zero learning curve from Excel.** Every element that might need explanation documents itself in place through the Socket Legend, hover tooltips with Excel equivalents, catalog descriptions, and the Reference overlay. Someone who knows Excel should be able to build a graph with no outside help.
- **The graph is the subject; chrome recedes.** Toolbars, menus, and panels stay neutral so nodes and cables hold visual focus.
- **Edits commit on Enter or blur, never per keystroke.** Text fields hold a local draft and propagate only on commit; Escape reverts. This matches editing an Excel cell.
- **Units carry through.** Values keep their units across calculations, and unit conversion is explicit. New nodes respect dimensional units by default.
- **Accessibility is built into the structure.** The Atkinson Hyperlegible typeface and colorblind-considerate socket palette are foundational constraints. Motion is functional and never degrades clarity: cables keep full curve fidelity during drag, pan, and zoom.

## Accessibility & Inclusion

- Target WCAG AA contrast (4.5:1) for body and UI text in both dark and light themes on the Default and Colorblind-safe palettes.
- Type is Atkinson Hyperlegible Next (UI) and Atkinson Hyperlegible Mono (code and values), the Braille Institute's legibility family. This is a fixed constraint.
- Socket-type colors remain distinguishable across common color-vision deficiencies. Adjust existing hues conservatively rather than replacing them with pairs that collapse under colorblind simulation.
- Tooltips carry structural meaning only (what a control does or its Excel equivalent), never dynamic data, keeping hover and screen-reader output predictable.
- Respect reduced-motion preferences: any animation needs a non-motion equivalent.
