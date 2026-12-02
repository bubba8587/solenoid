---
title: "A blank in a formula comparison acts as 0 or empty text, matching Excel"
proposed_ring: B
ask: human
made_by: ai
by: Claude
date: 2026-11-04
parents:
  - "[[A5]]"
  - "[[A6]]"
---
## Decision

Currently, comparing against a blank in a formula returns blank: with `x` blank, `x > 5`, `x = 0`, and `ABOVE(x, 5)` all return blank. In Excel, blanks coerce to `0` or `""`, so `x = 0` is `TRUE` and `x > 5` is `FALSE`. Because comparison functions match operators, this choice decides both on the formula surface; comparison cards still return blank either way.

## Why

Excel parity and keeping blanks distinct from zero directly conflict here. Turning a missing value into `0` hides missing data, while keeping blanks blank breaks standard Excel `IF(x > 5, ...)` formulas.

## What ratifying means

- **Lean:** Reject — keep blanks blank in formulas and document the divergence from Excel.
- **Ratify:** Formula comparisons coerce blanks to `0` or `""`, so `IF(x > 5, ...)` with blank `x` takes the false branch.
- **Reject:** Formula comparisons continue returning blank when either operand is blank.
