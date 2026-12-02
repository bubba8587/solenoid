---
aliases: ["Bordered-grid fill"]
tags: [spec, computation]
---
<!-- [[C102]] gridFillThenForecast -->

# Spec: Bordered-grid fill

Serves [[C102]] gridFillThenForecast. This spec defines the Interpolate node's `grid` mode and the matrix form of the `INTERPOLATE` formula, which fill blank cells in a numeric table of Z values using bilinear interpolation and surface forecasting.

Each column represents an X coordinate, each row represents a Y coordinate, and each cell represents a height at that (X, Y) point.

- **Files:** `fill_grid` and `fit_surface` live in `crates/solenoid-core/src/fns_lists.rs`, card axis reading lives in `grid_axis` (`nodes/stats.rs`), and behavior is verified by frozen fixtures and `stats.test.ts`.

## Inputs and coordinates

Coordinates arrive alongside the table rather than inside it. The Interpolate node takes three inputs — `z` (Table), `xs` (one X per column), and `ys` (one Y per row) — and outputs `result` (Filled). The formula form `INTERPOLATE(table, xs, ys, forecast)` is selected over the list form whenever the first argument is a matrix, because the Interpolate node is one node with List and Grid modes and therefore shares one formula name ([[B16]] oneFormulaSurface).

`grid_mode` (`fns_lists.rs`) normalizes the inputs:

- **Table shape and non-finite cells:** The input table is padded to a rectangle as wide as its longest row, and any cell that is not a finite number (blank, error, or text) becomes blank.
- **Empty table:** An empty table or a table with no columns returns null.
- **Unwired or omitted axes:** An unwired axis defaults to 1-based indices (1, 2, 3, and so on). In the formula form, an omitted or blank axis argument defaults the same way because a blank argument evaluates to null and formulas do not distinguish a wired blank; `INTERPOLATE(t, , , FALSE)` therefore sets the forecast flag alone.
- **Wired blank axis:** A wired axis whose cable carries a blank leaves the grid shape unknown, so the node returns null.
- **Axis validation:** A wired axis must contain exactly one finite number per column (Xs) or per row (Ys). A count mismatch returns `#SHAPE!` ("Xs has 3 values for 4 columns"), and any non-finite entry returns `#VALUE!`.
- **Error passthrough:** A table input object that arrives as an error passes that error through unchanged.
- **Units:** Grid filling preserves the input table's unit on every cell via `carryMatrixUnit` in the Interpolate node's TypeScript shell.

Tests:

- `stats.test.ts`: verifies `grid` mode's sockets (Z table and optional Xs/Ys inputs, one table output) and the list/grid socket swap, non-finite and errored cells treated as blank, unwired axes counting 1, 2, 3, a wired blank axis returning null, wrong-length (`#SHAPE!`) and non-finite (`#VALUE!`) axes, and `forecast` defaulting on and surviving a save.
- `formulaMatrix.test.ts`: verifies that `INTERPOLATE` with a matrix first argument matches the node's grid fill cell for cell, the forecast flag is the last argument, omitted or blank axes behave like unwired axes, a list first argument still invokes the list form, and a wrong-length axis returns `#SHAPE!`.
- `matrixUnitPolicy.test.ts`: verifies that the Interpolate node carries its table's unit.

## The two passes

Known cells are cells holding finite numbers, and they always pass through unchanged. The **coarse grid** consists of every row and column that contains at least one known cell.

- **Pass 1 (bilinear interpolation):** For each blank cell at (qx, qy):
  1. Find all coarse rows at or above qy and at or below qy (each sorted nearest first), and do the same for coarse columns around qx. If any of the four sides is empty, the cell lies beyond the data along that axis and cannot be enclosed, so pass 1 leaves it for pass 2.
  2. Retain at most the nearest `WIDEN = 4` coarse lines on each side.
  3. Test every candidate box formed by picking one line from each side, ordered nearest first. Skip any box that has a blank corner or is contested (below). The first surviving box fills the cell, allowing interpolation to bridge runs of missing samples while keeping the query point inside the box.
  4. Fill the cell by true bilinear interpolation of the four corners, matching MATLAB `interp2` and SciPy `RegularGridInterpolator` with `"linear"`: interpolate along X on the top and bottom edges, then along Y between them. When a box has zero width or zero height, the weight in that direction is 0.
- **Pass 2 (forecast):** When `forecast` is enabled (the default), every cell left blank by pass 1 is evaluated on a smooth surface fitted through all known points (`fit_surface`), covering scattered gaps and extrapolating beyond the data with a linear trend at the edges. Any non-finite surface value leaves the cell blank. When `forecast` is off, only cells enclosed by pass 1 are filled and all other blanks remain null so lookup tables do not extrapolate.

Tests: `stats.test.ts`: verifies bilinear blending for a new blank row and column (Z = x + y everywhere), filling a hole in a complete grid, forecasting a blank edge row or column from the trend while leaving it blank with `forecast` off, handling cells pass 1 cannot enclose with `forecast` off vs. on, and leaving unreachable cells blank.

## The widening cap

`WIDEN = 4` bounds the candidate box search. Without a cap, scattered data (such as a diagonal) rejects every candidate box and forces four nested loops to test every line combination, O(lines⁴) per cell, which takes seconds on a modest grid. Four lines still span runs of several consecutive holes, while anything sparser behaves as scattered data handled by the pass-2 surface.

Tests: `stats.test.ts`: verifies that a 100,000-row table fills successfully.

## Contested boxes

A candidate box is **contested** when any known point other than its four corners lies inside it. The solver skips contested boxes so the cell falls through to a wider box or to the fitted surface instead of ignoring nearer data ([[C102]] gridFillThenForecast).

- **Full box:** A box spanning two distinct rows and two distinct columns is contested by any known point inside it or directly on its edge.
- **Degenerate box:** A segment lying on a single coarse row or a single coarse column is contested only by a known point on that same row or column strictly between its two endpoints; known data on other rows or columns does not contest the segment.
- **Effect:** Uncontested segments along a table's border fill linearly between their two known endpoints, while interior cells whose boxes enclose nearer data curve with the fitted surface. On a sine-shaped diagonal with zero corners, for example, the only box with four known corners is the outer four zero corners; marking it contested prevents every blank cell from filling with flat zero.

Tests: `stats.test.ts`: verifies that on a sine diagonal with zero corners every blank fills and cells beside the diagonal lie between the corners and the diagonal rather than at zero, and that a blank between two known values on a row interpolates along that row even when other rows hold data.

## The forecast surface

`fit_surface(points)` returns a surface function of (x, y), or nothing when given no points:

1. It scales x and y to the interval 0 to 1 over the points' range for numerical stability, mapping any axis with zero spread to 0.
2. With 3 to 220 points (`fit_surface`, `fns_lists.rs`), it fits an exact thin-plate spline with kernel r²·log r and affine term a₀ + a₁x + a₂y, solved by Gauss-Jordan elimination with partial pivoting. Above 220 points, the O(n³) solve is too expensive.
3. With fewer than 3 points, more than 220 points, or a singular system (such as collinear points), it falls back to a least-squares plane whose slope terms are regularized by 10⁻⁶ times the matrix trace plus one; if that system still cannot be solved, it returns a flat surface at the mean of the known values.
