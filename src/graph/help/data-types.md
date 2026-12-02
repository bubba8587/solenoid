<!-- [[A1]] visualGraphCalculator, [[components#The design system]] (DESIGN.md § Voice) -->
Two rules govern every connection:

- **Families stay separate.** A value connects only to sockets of its own family or to a gray family-agnostic wildcard socket. Converting between families requires a **Cast** node (applied element-wise on lists). The sole built-in bridge is **Boolean ⟷ Number**, in both directions at every shape: `TRUE`/`FALSE` converts to `1`/`0`, and numbers convert to `TRUE` (non-zero), `FALSE` (zero), or blank (`NaN`).
- **Shape flows upward** along the ladder below. The one narrowing exception is the split-square **combo** socket: because a combo may hold a single value, it can feed a scalar socket of the same family, whereas a plain List socket cannot.

### Value families

- **Numeric**: numbers; the default family for arithmetic and statistics.
- **Text**: UTF-8 strings.
- **Date**: first-class calendar dates and times, distinct from plain numbers.
- **Complex**: real and imaginary components (`a + bi`).
- **Boolean**: `TRUE` or `FALSE`, evaluated with Kleene strong three-valued logic for blanks. Inside Formula nodes, Booleans also work as `1` and `0`.

### Containers and special types

- **Frame**: a data table of named, typed columns (similar to an Excel Table). Each column has a single type. Formula nodes do not accept Frames directly; use Frame nodes or a Computed Column instead.
- **Cube**: a nested table whose cells can hold scalars, lists, Frames, or other Cubes.
- **Wildcards**: gray Any-family sockets that accept and pass through any value family while keeping their shape rung.
- **Combo sockets**: split-square sockets that accept either a scalar or a list, and unwrap a single-item list to a scalar on output.
- **LAMBDA**: a reusable formula built with the LAMBDA node for `MAP`, `BYROW`, `BYCOL`, `REDUCE`, `SCAN`, `MAKEARRAY`, and computed columns. Renders with KaTeX inside Reports and Notes.
- **Chart**: a live figure that can be passed into Reports, Dashboards, HTML Pages, and Merge Plots.
- **Document**: a rendered Report or Note, passed to export nodes such as Write to Obsidian.
