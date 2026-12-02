---
aliases: ["Cable rendering knobs"]
tags: [spec, canvas]
---
<!-- [[A1]] visualGraphCalculator, [[C10]] socketLattice -->

# Spec: Cable rendering knobs

Serves [[A1]] visualGraphCalculator and [[C10]] socketLattice. This spec defines how wired cables render across the three cable shapes (spline, diagonal, and straight), how per-socket exit angles work, how Conduit lanes bundle into ribbons, and how Conduit runs trace across chains of Conduits as a single user-facing wire.

- **Files:** Edge rendering is implemented in `flow/FlowCableEdge.tsx`, path routing in `cablePaths.ts`, ribbon bundling in `ribbonCable.ts`, and Conduit run tracing in `conduitTrace.ts` backed by `conduit.rs` in the graph core.

## Names

- **Conduit:** The block bundler node (`ConduitNode`), supporting up to `CONDUIT_MAX_LANES` (8) lanes where lane `i` forwards input `in_i` directly to output `out_i`.
- **Ribbon:** A bundled cable representing 2 or more Conduit lanes drawn as a single wide trunk.
- **No Manifold node:** There is no Manifold node type; any saved graph referencing one loads it as a Placeholder like any other unknown type.

## Drawing one cable

`FlowCableEdge` is the single edge component used by both the main canvas and composite drill-in surfaces.

- **Strokes and hit targets:** Visible strokes render as React Flow `BaseEdge` elements with inline styling, while a separate `.solenoid-cable-hit` path handles pointer events ([[react-flow-surface-contract]]). The hit path is wider than the visible stroke: `CABLE_HIT_W` is 28 on coarse pointers and 20 otherwise, ribbon trunks use 30 or 22, and fan branches use 24 or 14. Where a cable meets a compressed Conduit, the hit path—never the visible stroke—is dashed short of the block's endpoints so the underlying Conduit remains clickable.
- **Opacity:** Resting opacity is 0.72, hovered or selected opacity is 0.9, and ghost opacity is 0.65. The HTML-in-Canvas layer mirrors the resting value, so both layers must stay synchronized.
- **Scoped store subscriptions:** Every subscription uses a per-edge selector so store notifications re-render only edges whose derived state changed. A compute pass updates `cableValueStore` for all cables, yet only combo cables whose resolved color changed repaint. Standalone cables watch only their own hover flag, whereas ribbon members share hover appearance. Conduit geometry updates trigger re-renders for ribbons and for any plain cable whose endpoint plugs into a Conduit so unribboned lanes re-anchor when the block expands.
- **Path caching and React hooks:** Each edge caches its routed path keyed by the geometry inputs and evicts its cache entry on unmount to prevent unbounded growth across create/delete churn. All hooks run before the hidden-cable early return because collapsing a group toggles visibility during an edge's lifetime and hooks below an early return would break React's hook order.
- **Collapsed groups and first-frame fallback:** An endpoint on a hidden member of a collapsed group redirects to that group's pill for that socket ([[group-collapse]]). A ribbon whose destination has not yet mounted (its first frame) or whose Conduit has not yet published its layout renders as a plain cable for that frame.
- **Entrance draw-on:** On marketing stages (`.sol-flow-reveal`), every live cable draws linearly from source to target on mount after cards appear (`sol-cable-draw 0.72s linear 0.28s`), reeling its dash offset to zero with `pathLength={1}` so the dash stays exact while React Flow settles handle positions. Ghosts and `prefers-reduced-motion` (checked once per session) skip the draw-on. Reveal stages enable flow beads locally after draw-on finishes without modifying the persisted setting, since the marketing site shares local storage with the app.

## Exit angles

Per-socket exit-angle overrides are stored in `cableAngleStore.ts` (`cableAngleStore`), keyed by `${nodeId}::${socketKey}`.

- **Scoped updates:** Set, get, and clear operations affect only the targeted node and socket, and listeners are notified only when a value actually changes (setting an unchanged angle, clearing a missing key, or an empty forget produces no notification).
- **Conduit integration:** Each Conduit writes its snapped rotation angle for every input and output lane so cables depart and arrive perpendicular to its faces ([[conduit-lane-faces]]).
- **Path consumption:** `FlowCableEdge` reads `cableAngleStore` and supplies `sourceAngleDeg` and `targetAngleDeg` to `getCablePath`, falling back to the socket's cardinal side when no override exists. Angles are measured in degrees clockwise from +X (0° right, 90° down), matching `AngleDial`.
- **Tests:** `cableAngleStore.test.ts` verifies per-node and per-socket scoping and silent no-op updates.

## Ribbons

A ribbon forms automatically whenever 2 or more non-ghost cables leave one visible Conduit's outputs and terminate at the same entity: either another visible Conduit's inputs or a single collapsed group's combined input pill. Destination resolution checks collapsed group pills first (since a hidden target Conduit belongs to its collapsed group) before checking visible Conduit inputs. `ribbonForConnection` derives ribbon membership fresh on every render without caching it in state. Ghost cables (`cableGhostStore`) never join ribbons. Members are sorted by lane index, with the lowest lane acting as the representative (`repId`).

```mermaid
flowchart TD
    c["cables leaving one visible<br>Conduit's outputs"] --> dest["resolve each destination: a collapsed<br>group's pill first, else a visible<br>Conduit's lane input"]
    dest --> same{"2 or more going<br>to the same entity?<br>(ghosts never count)"}
    same -->|yes| rib["one ribbon: members by lane,<br>the lowest lane its representative"]
    same -->|no| plain["plain cables"]
```

- **Trunk and fan rendering:**
  - The ribbon renders as a single wide neutral trunk (`RIBBON_WIDTH` 7.2, `#8a909c`) with flat butt caps, fanning into per-lane branches near each Conduit face or landing whole on a collapsed group's combined pill.
  - Only the representative draws the trunk, while each member draws its own fan branches to its own sockets. Branch attachment slots distribute across the trunk width in lane order on each side so fans never cross and no member needs to look up another lane's coordinates.
  - The trunk spans from a merge point `RIBBON_SPLIT` (24px) beyond the source Conduit's output face to a split point `RIBBON_SPLIT` before the target Conduit's input face.
- **Unified interaction:** Hover, selection, and deletion treat the ribbon as a single unit. Hover state is shared via `ribbonHoverStore`, clicking selects `repId`, and deleting on the canvas removes all member cables.
- **Temporary separation:** A ribbon separates into individual cables whenever either endpoint Conduit is selected. Selecting one of those separated cables pins the separation open (`pinRibbonSeparation`, keyed by the selected cable ID) so the ribbon stays split while that cable remains selected; pins are pruned automatically on read once the cable is deselected.
- **Computed lane geometry:** Ribbon endpoints are computed mathematically rather than measured from the DOM, sharing lane constants with `ConduitComponent`. `ConduitComponent` publishes live angle and scale updates that edges subscribe to so trunks track expand and collapse transitions. Layout remains null until the Conduit mounts and publishes, and a cable may arrive one frame before the Conduit republishes an updated lane count.
- **Flow beads:** When animated cable flow is enabled (`cableFlowStore`, persisted), live cables display moving beads flowing from output to input:
  - Each bead is a 0.01-length dash rendered with `strokeLinecap="round"` (producing a circle as wide as the stroke; a butt cap would flatten it into a sliver) separated by a long gap.
  - A negative dash offset animates along the source-to-target path by exactly one dash period (`FLOW_PERIOD` 72px per `FLOW_DURATION` 2.25s, matching `.solenoid-cable-flow` in `canvas.css`), keeping pixel speed constant across all cable lengths with seamless looping.
  - Within a ribbon, each segment receives a negative `animation-delay` proportional to its upstream path length so beads flow continuously across source fan, trunk, and target fan. The source fan length is approximated as `RIBBON_SPLIT` (accepting a few pixels of per-lane variance), and non-representative lanes still compute the trunk length solely to calculate their target fan delay.

### Ribbons out of a collapsed group

The inverse case (`kind: "groupSource"`) occurs when 2 or more outputs from a Conduit hidden inside a collapsed group exit that group toward the same external destination:

- `recomputeGroupCollapse` collapses all crossing `out_*` sockets of the hidden Conduit into a single combined readout row and pill (`RetainedTerminal.lanes`).
- `groupSourceRibbon` (`ribbonCable.ts`) gathers that Conduit's non-ghost `out_*` cables heading to the same destination (a visible Conduit or another collapsed group) in lane order. Fewer than two cables draw individually without forming a ribbon.
- `FlowCableEdge` draws a trunk directly from the group's output pill without a source fan, terminating either in a target fan at a visible Conduit or directly at another collapsed group's input pill.
- Flow beads phase-chain across the trunk and target fan as usual, with no wide output stadium.

## Conduit runs

A single cable segment is only part of a logical wire ([[type-propagation-on-in-place-socket-retype#Relays are transparent]]). Because a Conduit is pure wiring rather than computation, the meaningful user entity is the full **run**, traced by `conduitPath` in `conduitTrace.ts` (backed by `conduit_path` in `conduit.rs`) in two phases:

1. **Upstream chain walk:** Starting from the clicked cable, while its source node is a Conduit, step backward to the single cable feeding the matching input lane (each input lane accepts at most one cable). Stop at a non-Conduit node or an unwired Conduit input lane, which becomes the run's origin.
2. **Downstream tree walk from origin:** Starting from the origin cable, follow every cable exiting each Conduit's matching output lane (an output lane can fan out to multiple cables). Any cable entering a non-Conduit node—or a Conduit lane with no outgoing cables—is a terminal.

- **Origin-first traversal and termination:** Starting the downstream walk from the origin rather than the clicked cable guarantees that clicking any branch of a fan-out includes all sibling branches and resolves every segment of the run to the exact same result, enabling the Cable inspector's single-run check. A `seen` set breaks Conduit cycles (`#CIRC!`), and `MAX_HOPS` (512) bounds pathological fan-out. A cable with no Conduit at either end forms a single-segment run.
- **Return shape:** `conduitPath` returns all cables in the run (upstream first, including the clicked segment), the origin (a Conduit only if its input lane is unfed), the terminals (a Conduit only if its output lane is unused), and `via`, the upstream-to-downstream list of traversed Conduits.
- **Cable inspector consumer:** The Cable inspector displays the run's origin under From, one To row per terminal, and a quiet Via row naming traversed Conduits, reading value, annotation, and Frame shape from the origin via `cableValueStore` without recomputing (every terminal receives the origin's value unchanged). The inspector opens only for one selected cable or one complete Conduit run; arbitrary multi-selections and single bundled ribbon cables are ambiguous and show nothing (a selected complete run is allowed because its ends are resolved). Its close button collapses the panel to a chip while preserving selection, whereas clicking the canvas deselects.
- **Double-click selection (`selectRun`):** Double-clicking a cable selects every segment in its run so the entire path highlights and Delete removes all segments at once (no-op on single-segment runs). Holding Ctrl, Cmd, or the touch multi-select toggle adds the run to the existing selection. Because the surface sets `zoomOnDoubleClick={false}`, double-clicks are detected via `e.detail >= 2` inside `onClick` (never `onDoubleClick`), checked before single-click selection and deselection so the second click does not toggle the cable off first.
- **Tests:**
  - `conduitTrace.test.ts` verifies standalone cables, bidirectional Conduit resolution, upstream-first chained runs, fan-outs resolving identically from any branch, dead-end Conduit lanes, and cycle termination.
  - `coreConduitWalks.test.ts` verifies `conduitPath` against frozen snapshots on seeded random graphs with chains, fan-outs, and loops.

## Inserting a Conduit

The cable context menu's Insert Conduit command (`insertConduitForCables` in `canvasActions.ts`) splices selected cables through newly created Conduits in six steps:

1. **Resolve endpoints:** Each cable endpoint uses its socket position, or its collapsed group's pill position when the socket belongs to a hidden group member (whose expanded layout position differs from the visible pill).
2. **Group lanes by source socket:** Cables sharing a source socket merge into one lane rather than one lane per cable, allowing fan-outs to ride one lane and re-fan at the Conduit's output. Each lane's midpoint and flow direction are the mean of its cables.
3. **Sort lanes:** Lanes are ordered top-to-bottom (then left-to-right) so lane 0 is at the top and spliced cables do not cross.
4. **Chunk and place:** Lanes are chunked by `CONDUIT_MAX_LANES`, placing each Conduit at its chunk centroid rotated to the mean flow direction snapped to 45°.
5. **Clear covering cards:** Because Conduits render behind nodes, placing a centroid under a card would make it invisible and unclickable. Each Conduit is nudged downward past any covering card for up to four passes, ignoring expanded group boxes and hidden members while treating collapsed groups as opaque obstacles.
6. **Rewire:** Original cables are deleted and rewired through the new Conduit lanes, and selection is cleared.

## Diagonal and straight: the walk router

Both diagonal and straight cable modes share a single constructive router (`routeWalk` and `solveWalk` in `cablePaths.ts`), parameterized by compass divisions: `div = 8` produces 45° segments and turns (diagonal), while `div = 4` produces 90° segments and turns (straight) with rounded `Q` corners of radius `CORNER_RADIUS` (8, capped at half the shorter adjacent leg). Every cable in these modes uses this router, with or without angle hints, and satisfies five invariants by construction with no kink-prone fallback:

- The path starts and ends exactly on the sockets.
- A rigid directional stub exits and enters each socket along its exact direction.
- All interior segments follow valid compass headings.
- Every compass turn is exactly one step: at most 45° in diagonal mode and exactly 90° in straight mode.
- The only non-compass turn occurs where an **off-grid stub** (a rotated socket direction on the 15° angle-hint grid) meets the first compass leg, turning by at most the snap offset (≤ 22.5° in diagonal mode, ≤ 45° in straight mode), preventing angles between 45° and 90° in straight mode.

- **Walk candidate family:** A **walk** is a sequence of compass headings where consecutive headings differ by one step. Candidates follow the pattern "turn back `b` steps, forward `b + r + e` steps, back `e` steps" (where `r` is the net rotation from exit heading to entry heading), evaluated in both rotation directions using unwrapped integer heading indices so adjacency is plain integer succession and only the final direction lookup wraps.
- **Walk selection:** The router picks the **shortest solvable walk overall**, using fewest turns and preferred rotation direction only as stable tie-breakers (preserving insertion order of preferred rotation first, then smaller `b`). The rotation preference varies continuously with endpoints, flipping only at collinear head-on symmetries. Keeping total length as the primary criterion ensures seamless handoffs as walks become feasible at the exact length of their wider extensions, whereas ranking by turn count first would introduce visible jumps.
- **Closed-form leg lengths (`solveWalk`):**
  - Any leg between two same-direction turns retains a minimum length so it cannot collapse and fuse two turns into a sharper corner.
  - Any leg between two opposite turns may collapse to zero, merging its neighbors into one straight segment.
  - Any leg adjacent to an **off-grid stub** stays held open at the minimum length so the snap offset cannot fold into the next turn and create turns up to 135° in straight mode.
  - Remaining displacement is split between the unique pair of adjacent walk headings that bracket it and distributed evenly across legs on each heading, naturally centering the diagonal of a Z-shaped route.
- **Distance scaling and retry:** Stub length is `min(14, dist / 4)` and staircase minimum length is `min(14, dist / 8)`, where 14 is `DIR_LEAD`. Shrinking the minimum faster than the stub keeps close-range walks solvable. If no walk solves, the minimum halves repeatedly down to 0.25 until a valid walk succeeds.
- **Corner rounding and vertex deduplication:** Straight mode caps each corner radius at half the shorter adjacent leg so adjacent arcs never overlap, and drops collinear vertices along straight runs. Vertices closer than `DEDUP_EPS` (0.01) to the previous vertex are merged; keeping this threshold well below 1px prevents deleting real short legs that would skew neighboring headings off-grid.
- **Inherent discontinuities:** Two unavoidable discontinuities remain: sockets closer than Euclidean distance 15 (`STRAIGHT_THRESHOLD`, deliberately not per-axis) draw as a straight line, and equal-length competing walks can swap (including mirror flips when sockets face head-on).
- **Why one walk router:** The previous heuristic routers (`getDiagonalPath`, `getSmoothStepPath`, `withAngleLeads`) required fallbacks that produced visible kinks; enforcing constraints by construction eliminates fallbacks entirely. **Reopen if:** cables require obstacle avoidance, which walk families do not support.
- **Tests:** `cablePaths.test.ts` checks endpoints, stubs, headings, and turn bounds over random configurations plus close, aligned, and behind edge cases, and verifies continuity across simulated 0.5 px drags crossing walk-family boundaries (permitting jumps only across equal-length ties, excluding straight-line collapse and head-on mirror lines).

## Spline

Spline cables are computed by `getAngleBezierPath` in `cablePaths.ts` as a single cubic Bézier curve whose control arms align with each socket's exit and entry direction (using the angle hint if set, otherwise the socket's cardinal side).

- **Arm length formula:** Both control arms share the length `max(40, min(dist × 0.4, the farther travel along either socket's direction + 40))`, never exceeding `max(40, 0.4 × dist)` and varying smoothly with position so dragging never jumps.
- **Preventing excessive bend-back:** Because long equal arms double back when sockets have little sideways separation, the cap trims arms only where needed:
  - With ample sideways spacing, nothing is trimmed and the curve extends visibly (30 px or more) along each socket's direction before turning.
  - With tight sideways spacing, the 40 px allowance preserves a clear socket lead while holding bend-back to roughly 10–20 px (compared to 50–70 px uncapped).
  - When an endpoint faces away from its target (such as a rotated Conduit), travel against its own direction is large, so its loop retains full control arms.
- **Socket tangents and straight collapse:** The curve leaves each socket tangent to its exact direction with no rigid straight lead. It collapses to a straight line only under the Euclidean `dist < 15` test, so sockets aligned on one axis (for example, directly below an east-facing Conduit) still draw as curves.
- **Tests:** `cablePaths.test.ts` verifies no collapse for axis-aligned sockets, exact tangents with and without angle hints, bounded bend-back with clear leads, finite smooth curves with arm length ≤ `max(40, 0.4 × dist)` across all Conduit angle pairs over a position grid, and collapse only when sockets nearly touch.
