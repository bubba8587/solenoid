---
aliases: ["Graph load / teardown performance"]
tags: [spec, documents]
---
<!-- [[B3]] sameNodeEverywhere -->

# Spec: Graph load / teardown performance

Serves [[B3]] sameNodeEverywhere. This spec defines the performance mechanisms that keep graph teardown and rebuild fast across document loads, document switches, AI rewrites, and undo/redo restores.

- Loading a document tears down the current graph and builds the replacement through `rebuildGraph` in `persistence.ts`.
- Because every card renders inside one React tree and React Flow measures its own handles, load performance depends on four costs: the number of React Flow commits, the number of cards that re-render, the length of the async chain during construction, and per-node store cleanup.
- Load timings are profiled on a production build in Chrome's Performance panel. Enabling `perfProbe.ts` (by setting `window.__solenoidPerf = true` and reading `window.__solenoidStats()`) breaks a pass down by card type; recorded measurements live in `docs/dev-notes.md`.

## One commit per rebuild

- The main canvas surface (`flow/FlowCanvas.tsx`) installs an editor pipe that listens for `nodecreated`, `noderemoved`, `connectioncreated`, and `connectionremoved`.
- The first event queues a single `syncTopology` call, and subsequent events arriving while that call is queued are coalesced without queueing additional work.
- The queued sync waits while `isGraphRebuilding()` is true, re-checking on a zero-delay timer until the rebuild finishes. As a result, hundreds of node and cable events during a load collapse into one `setNodes` / `setEdges` commit.

```mermaid
flowchart LR
    ev["hundreds of node and cable<br>events during a load"] --> q["the first one queues one<br>syncTopology; the rest add nothing"]
    q --> wait{"still rebuilding?"}
    wait -->|"yes: check again<br>on a zero-delay timer"| wait
    wait -->|no| commit["one setNodes / setEdges commit,<br>unchanged nodes and edges<br>keeping their objects"]
```

- The composite drill-in surface (`flow/FlowCompositeOverlay.tsx`) installs the same event pipe guarded by its own `s.rebuilding` flag. After its topology sync completes, it also recomputes the graph and schedules autosave.

## Survivors keep their identity

- `syncTopology` (`flow/FlowSurface.tsx`) rebuilds the React Flow node and edge lists from the editor, while `mergeFlowNodes` (`flow/flowModel.ts`) reuses the previous object whenever nothing React Flow tracks has changed so memoized cards skip re-rendering.
- A node retains its existing object when its position, `parentId`, `zIndex`, `className`, and `draggable` are all unchanged. When any of those fields change, it receives a fresh object that preserves the previous `selected` flag and `data.version`.
- An edge retains its existing object whenever an edge with the same id already exists.
- Together, single-commit batching and object reuse ensure that adding or removing a single node re-renders only that card, and that restoring a full snapshot during a large undo avoids quadratic cost in the node count.

## Re-renders during a rebuild

- While `isGraphRebuilding()` is true, per-card re-render requests (`bumpNode`) accumulate inside the surface and flush in one commit when the outermost rebuild finishes (`onGraphRebuildEnd`), preventing a load's compute pass from triggering one commit per card.
- Position updates or re-render requests targeting a card that React Flow has not mounted yet are ignored because the topology sync constructs that card directly from the editor state.
- The loading curtain updates its subscribers only when its displayed percentage changes, because each notification triggers a synchronous render.

## Layout reads come in one batch

- After rendering, each card measures its socket rows, output socket, header, and Note dot.
- Each DOM read is queued alongside the write it feeds through `measureThenWrite` (`components/layoutBatch.ts`). All reads for a commit execute before any writes and before paint, so the browser performs one layout pass per commit instead of one forced layout per card.
- Cards share a single `ResizeObserver` via `observeResize`, delivering all size changes in a frame through one callback and one commit.
- **Reopen if:** a card reads DOM layout inside an effect outside `measureThenWrite` (causing forced-layout counts to climb), or React Flow adds a batched path for its own per-card `updateNodeInternals` measurement.

## Teardown

1. `rebuildGraph` removes every connection and then removes every node one at a time.
2. `rebuildGraph` resets every node-keyed store in a single pass with `forgetAllNodes()` (`nodeStoreRegistry.ts`).

- The per-node `noderemoved` handler in `FlowCanvas` (`settleNodeRemoved` in `canvasActions.ts`) skips `forgetNodeDeep` while a rebuild is active, because some stores scan their entire map per removal, which would scale as nodes × entries. The single `forgetAllNodes()` pass replaces that per-node cleanup.
- Every store that registers a per-node forgetter must also register a bulk reset with `registerNodeForgetAll`, preventing stale entries from surviving a rebuild ([[stores#The rules]]).

Tests:

- `nodeStoreRegistry.test.ts`: verifies that `forgetAllNodes` resets scanning stores in one pass.
- `sourceInvariants.test.ts`: verifies that every store registering a per-node forgetter also registers a bulk reset.

## Build: construct, then add in batches

1. `rebuildGraph` constructs every node synchronously: it resolves the class from the registry (or falls back to a Placeholder for an unknown type), restores saved state, records the saved-id-to-fresh-id mapping, and seeds the name, size, collapse, and flip stores.
2. `rebuildGraph` adds and positions the constructed nodes in chunks of 24. Within each chunk, every node runs `addNode` followed by `moveNode` concurrently under one `Promise.all`, preserving add-before-move ordering per node while awaiting once per chunk instead of once per step.

- A sequential per-node `await addNode; await moveNode` loop would incur roughly 2N sequential async hops, which previously dominated load time.

## Loading curtain

- When combined teardown and build work exceeds `SWITCH_CURTAIN_MIN_WORK` (300 total nodes plus connections), the "Loading graph" curtain appears before teardown begins, hiding node-by-node construction behind a progress bar.
- Both teardown and build items count toward the threshold because tearing down a large outgoing document can dominate switch latency.
- While the curtain is active, teardown yields to a paint every 24 removals and the build yields after each 24-node chunk so the progress bar repaints smoothly. Each paint yield awaits an animation frame followed by a zero-delay task; microtask-only yields would prevent the browser from painting the curtain or advancing the bar.
- Loads below the threshold never yield, and undo/redo restores pass `curtain: false` so they never display the curtain.

## The web node budget

- The web app displays a soft node budget, `WEB_DEMO_NODE_BUDGET` (300) in `nodeBudget.ts`. The status bar's node meter shifts to a caution color at 75% of the budget, and exceeding 100% displays a note recommending the desktop app. Nothing is blocked, and the desktop app enforces no budget. The constant is a tuning knob that should be updated when new measurements shift the threshold.
- **Measurement method:** The budget is benchmarked on a production build under phone emulation (412 × 915 viewport, device pixel ratio 2.6, 4× CPU throttling) using tiled copies of the personal-finance graph. Benchmarks time graph load, pan frame times, and a 30-step card drag at zoom 0.6 (`scripts/drag-probe.mjs` drives the drag; `scripts/zoom-perf-probe.mjs` drives the pan). Recorded numbers live in `docs/dev-notes.md`.
- **Findings:** Load and pan costs scale roughly linearly with node count, while card drag stays responsive past 460 nodes and breaks down by 616 nodes. A budget of 300 is twice the graph size a phone handles comfortably while leaving headroom below the drag knee. Panning is the next bottleneck because the viewport uses no compositing layer during a pan, forcing every frame to repaint visible content.
- **Reopen if:** panning gains a compositing layer on coarse pointers ([[html-in-canvas#The GPU texture budget]] explains why it currently has none), which would shift the performance knee.
