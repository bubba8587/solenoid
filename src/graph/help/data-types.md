<!-- [[A1]] visualGraphCalculator, [[components#The design system]] (DESIGN.md § Voice) -->
Color marks the value family; shape marks the dimensionality. Two rules govern every connection:

- **Families stay separate.** A socket connects only to its own family or to a gray wildcard. Use **Cast** to convert between families (applied element-wise on lists). The sole automatic bridge is **Boolean ⟷ Numeric** in both directions at every shape (`TRUE`/`FALSE` ↔ `1`/`0`, non-zero → `TRUE`, `0` → `FALSE`, `NaN` → blank).
- **Shape flows upward** along the ladder below. The one narrowing exception is the split-square **combo** socket: because it may hold a single value, it can feed a scalar socket of the same family.

### Non-obvious type rules

- **Date:** A calendar point in time (`01-Jan-0001` onward), not a number. Date arithmetic is limited to shifting by days, subtracting two dates, or averaging dates.
- **Boolean:** `TRUE` or `FALSE`, evaluated with Kleene strong three-valued logic for blanks. Works as `1` and `0` in formulas.
- **Frame:** Named, typed columns (one type per column). Formula nodes do not accept Frames directly; use Frame nodes or **Computed Column**.
- **Cube:** Nested table whose cells can hold scalars, lists, Frames, or other Cubes.
- **Combo (split square):** Accepts either a scalar or a list; unwraps a single-item list to a scalar on output.
- **Any (gray):** Accepts any value family while keeping its shape rung (a gray List still refuses a Frame).
- **As-is (hollow):** **Any Data** (hollow square) accepts any data value up to a Matrix without reshaping; **True Any** (hollow ring) accepts anything, including LAMBDA, Chart, and Document.
- **Special:** **LAMBDA** (reusable formula for `MAP`, `BYROW`, `BYCOL`, `REDUCE`, `SCAN`, `MAKEARRAY`, and computed columns; renders with KaTeX in Reports and Notes), **Chart** (live figure for Reports, Dashboards, HTML Pages, and Merge Plots), and **Document** (rendered Report or Note for export nodes).
