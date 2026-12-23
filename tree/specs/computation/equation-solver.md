---
aliases: ["Equation solver"]
tags: [spec, computation]
---
<!-- [[B11]] -->
<!-- [[B11]] maximalMerge, [[C139]] mathlibLaws -->

# Spec: Equation solver

Serves [[B11]] maximalMerge. This spec defines the Equation node's relation syntax, socket behavior, three-layer solver, scale-invariant tolerances, and unit handling.

The **Equation** node holds one relation (`LHS = RHS`), solves it for whichever single variable is left unwired, and provides a Check output showing whether the relation holds when all variables are wired. Every variable has both an input socket and an output socket.

- **Files:** `EquationNode` lives in `nodes/equation.ts`, its solving layers live in `crates/solenoid-core/src/nodes/formula.rs` ([[node-bodies]]), TVM extends `EquationNode` with a fixed relation (`TvmNode extends EquationNode` in `nodes/finance.ts`), and Triangle Solver uses its own solver (`triangle_solver`, `crates/solenoid-core/src/nodes/packs.rs`).

## Which cards are relations

- **Fixed-relation nodes:** TVM (`TvmNode`), Compound Growth, and Effective Rate (locked `EquationNode` instances from the catalog) are fixed-relation Equation nodes that solve for whichever variable is unwired. Settings on these cards exist only for options that change the relation itself: TVM's payment timing switches its relation (`TVM_TIMING_EXPRS`), while every numeric quantity (including compounds per year) is exposed as a variable.
- **Nodes excluded from conversion:** Depreciation, derived quantities (IPMT, PPMT, CUMIPMT, and ISPMT), DOLLARDE and DOLLARFR, bonds and T-bills, and DIST/INV pairs (which have no closed-form inverse) are intentionally kept as separate nodes.
- **Closed-form scope:** The solver is Solenoid's own implementation with no external algebra library, keeping the bundle small and dependency-free. Quadratics return all real roots, while degree-three and higher equations are not solved in closed form; demand for closed-form cubic or higher roots (or a bundled CAS) would reopen this decision.

Tests: `finance.test.ts`: verifies that TVM solves payment at zero rate, passes the fixed rate out its own socket, and swaps relations on payment-timing changes without altering sockets.

## Parsing and sockets

- **Relation syntax:** The relation must contain exactly one top-level `=`. Zero top-level `=` signs display "An equation needs one = sign, like V = I * R", multiple `=` signs display "Use exactly one = sign", and parse errors display "Syntax error" as the card's in-card message.
- **Variable sockets:** Every variable name in the relation creates both an input socket and an output socket of that name, alongside a `holds` output labeled "Check". Editing the relation creates sockets for new variables and returns departing names so the caller prunes departing cables before removing sockets ([[input-cable-pruning#The ordering rule]]).
- **No inline literals:** A variable is known only through its cable. The Equation node declares no literal map so saves and seeds cannot hide known values ([[C28]] literalsIffEditable).

Tests:

- `nodes/formula.rs` inline tests (solenoid-core): verifies that relations split only on top-level `=`.
- `polyform.test.ts`: verifies that the Equation node carries a description for each variable.

## What the card does with its inputs

A variable is **known** when its input socket is wired (even if the cable carries a blank) and **unknown** when unwired. Each known variable's output passes its input through unchanged.

```mermaid
flowchart LR
    v["each variable"] --> w{"its input wired<br>(even with a blank)?"}
    w -->|yes| known["known: its output<br>passes the input through"]
    w -->|no| unk["unknown"]
    unk --> count{"how many unknowns?"}
    count -->|"none"| holds["check the relation:<br>the Check output"]
    count -->|"one"| solve["solve for it"]
    count -->|"two or more"| ask["Wire in all but<br>one variable"]
```

- **Two or more unknowns:** The card displays "Wire in all but one variable".
- **No unknowns (Check):** The Equation node evaluates both sides and outputs whether they agree on `holds`. Values compare with `equals_within` using a relative tolerance of 10⁻⁹ plus an absolute floor near zero (so cancellations leaving 5.55E-17 still hold; this is the one tolerance in the solver that is not purely relative). Lists compare cell by cell, scalars broadcast against lists, and ragged tails compare as null. When units are present, dimensions compare first: different dimensions return `#UNIT!` "The two sides carry different units", and distinct currencies return `#UNIT!` instead of matching by magnitude ([[C25]] firstClassUnits). Evaluation failures return `#VALUE!`.
- **One unknown (Solve):** The Equation node solves for the unwired variable and records its name in `solvedFor` for the card's accent highlight. Any error on a known variable passes through as the result, and a blank known produces null.

Tests: `nodes/formula.rs` inline tests (solenoid-core): verifies that `equals_within` is relative with an absolute floor near zero.

## Solving for one unknown

The three solver layers run in order:

```mermaid
flowchart TD
    u["one unknown"] --> q{"1. the residual fits<br>a quadratic? (scalars only)"}
    q -->|"yes, and each<br>root checks out"| roots["every real root<br>(a line solves exactly)"]
    q -->|no| once{"2. the unknown appears<br>once, behind invertible steps?"}
    once -->|yes| iso["invert step by step:<br>an exact formula, lists too"]
    once -->|no| num{"3. scalars only?"}
    num -->|no| shp["#SHAPE!"]
    num -->|yes| grid["walk a log grid to ±10¹²,<br>bisect each sign change;<br>the root nearest zero"]
    grid -->|"none"| sol["#SOLVE!"]
```

- **1. Quadratic sniff (scalar knowns only):**
  - `sniff_quadratic` probes `residual(x) = LHS(x) − RHS(x)` at 0, 1, and −1 to fit a·x² + b·x + c exactly, then checks the fit at 2.5, −3.75, 17, and −41.5. Any deviation beyond 10⁻⁹ of the local scale (the largest of the residual and the fit's terms at that probe, with no fixed floor) rejects the fit, turning away square roots, trig functions, and 1/x.
  - When the fit holds, `solve_quadratic` returns:
    - Both real roots as an ascending list, computed with the numerically stable formula.
    - A single scalar for a double root (discriminant within 10⁻¹² of zero, relative).
    - `#SOLVE!` "No real solution: the quadratic's discriminant is negative" for a negative discriminant, once numeric root-finding (layer 3) has also found nothing (any root found by layer 3 takes precedence).
    - Fallthrough to the next layer when a is effectively zero (degree below 2), except for a linear equation whose unknown appears more than once (which isolation cannot handle): that case solves directly as −c/b (`solve_linear`) instead of numerically so `p = r·u − f − c·u` produces exact 400 rather than 400.0000000001.
  - Because seven probes cannot distinguish a polynomial from a piecewise expression matching at those points (`MIN(x, 30)·x`, or an `IF` branching past 41.5), every candidate quadratic or linear root is substituted back into the residual (`root_holds`, within 10⁻⁹ of the fit's term sizes at that root, with no fixed floor). Any root failing verification routes the equation to later layers.
  - This layer runs before symbolic isolation because isolation selects only the principal square root and would lose negative roots (x² = 36 must return [−6, 6] rather than only 6).
- **2. Symbolic isolation (`isolate`):**
  - When the unknown appears exactly once in the relation, the solver walks down the side holding it, inverting one operation at a time onto the opposite side:
    - `+`, `−`, `×`, and `÷` invert to their opposites, accounting for which operand holds the unknown.
    - `u^n = O` becomes `u = O^(1/n)` and `b^u = O` becomes `u = LN(O)/LN(b)`; `POWER` inverts the same way.
    - `LOG(u, b) = O` becomes `u = b^O` and `LOG(x, u) = O` becomes `u = x^(1/O)` (default base 10).
    - Unary minus negates the opposite side, and `u%` becomes `O·100`.
    - Single-argument invertible functions: `SQRT` (squaring), `EXP` and `LN`, `LOG10` (`10^`), `SIN`/`COS`/`TAN` and their inverse trig functions, `SINH`/`COSH`/`TANH` and their inverse hyperbolic functions, and `DEGREES` and `RADIANS`.
  - Any other operation (`ABS`, or multi-argument functions without a clean inverse) aborts isolation.
  - The isolated expression is formatted as a fully parenthesized formula string and compiled by the standard evaluator, gaining list broadcasting, function dispatch, per-cell errors, and exact deterministic evaluation automatically. Inversion picks principal branches (positive square root, principal arcsine) so the returned value satisfies the equation while other branches defer to the numeric layer. An evaluation throw returns `#VALUE!` "Solving failed to evaluate".
- **3. Numeric root-finding (`solve_numeric`):**
  - Numeric root-finding serves as the dependency-free fallback (evaluating residuals via the compiled evaluator) when the unknown appears more than once or inside a non-invertible step. It supports scalar knowns only; list knowns return `#SHAPE!` "Numeric solving works on single values. With lists, this equation solves only where the algebra can be inverted".
  1. Build a sorted symmetric log grid containing 0 and ±10ᵏ for k from −6 to 12.
  2. Walk the grid. Any point whose residual is exactly 0 is recorded as a root. Across adjacent points where the residual changes sign, bisect for up to 200 steps until the bracket narrows within 10⁻¹² of its endpoints' magnitude. Because a sign change can also cross a pole (such as 1/(x − 3) at 3), a converged point qualifies as a root only if its residual is at most 10⁻⁶ times the larger of the bracket endpoints' residuals. Any non-finite residual during bisection abandons that bracket.
  3. Wherever the residual transitions between finite and non-finite across adjacent grid points (such as `SQRT(x − 2)` below 2 or `SQRT(2 − x)` above 2), bisect to locate the domain boundary and bracket between that edge and the finite grid point so roots near domain boundaries are not missed.
  4. Bisect all brackets and return the root closest to zero. Returning the leftmost bracket would pick the most negative root; for example, a TVM rate residual also crosses zero where 1 + r < 0, and −290% interest is never the intended result.
  5. If no root is found, return `#SOLVE!` "No solution found between ±10¹². The equation may have no real root here".

Tests: `nodes/formula.rs` inline tests (solenoid-core): verifies isolating each variable, inverting powers and functions, declining repeated or non-invertible unknowns, quadratic sniff acceptance and rejection, quadratic and linear roots, and numeric fallback including pole rejection and domain-edge roots.

## Every tolerance is relative

Serves [[C139]] mathlibLaws. Multiplying both sides of an equation by any nonzero k changes none of its solutions (mathlib `mul_right_inj'`: for k ≠ 0, k·a = k·b if and only if a = b; `Mathlib/Algebra/GroupWithZero/Defs.lean`), so no solver layer may behave differently for `C = k·x³` at k = 1 versus k = 10⁻¹⁵.

- Every solver check measures error relative to the magnitude of the terms under evaluation rather than a fixed floor of 1 (a fixed floor of 1 caused residuals of tiny equations like `C = k·x·x·x` at k = 10⁻¹⁵ to fall under 10⁻⁹ and pass as linear, returning 8 instead of 2).
- The Check output's `equals_within` intentionally retains its absolute floor near zero because it compares two completed values rather than internal solver steps.

Tests: `properties.rs` (solenoid-core) `an_equation_scaled_by_k_keeps_its_solutions`: verifies a cubic with three occurrences of the unknown, a quadratic, and x·eˣ = 5 across k from 10³ to 10⁻²⁰.

## Units

- The numeric solver layers operate on base-SI magnitudes by capturing each known's dimension and stripping its unit before solving.
- When the unknown has an isolated expression, the solved result receives that expression's derived dimension (`dim_eval_with_code`) together with its currency code (so a TVM payment on a dollar loan is tagged in dollars). When the unknown appears more than once and has no isolated form, the result stays a bare number rather than guessing a unit.
- Knowns whose units cannot combine return `#UNIT!`. An equation whose knowns carry no units produces bare numbers, and a dimensionless ratio known contributes its plain magnitude (so `y = r * x` with ratio r and x in meters solves y in meters rather than as a ratio).

Tests: `equationUnits.test.ts`: verifies R from volts and amps in ohms and ratio knowns contributing plain magnitudes. The other unit derivations (d = v · t solved for d and v, both roots of x² = A in meters, knowns preserving display units while computation runs in base SI) are frozen in `fixtures/core/nodes/EquationNode.json.gz`.
