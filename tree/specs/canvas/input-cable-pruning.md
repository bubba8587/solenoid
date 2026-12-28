---
aliases: ["Input-cable pruning"]
tags: [spec, canvas]
---
<!-- [[B11]] maximalMerge -->

# Spec: Input-cable pruning

Serves [[B11]] maximalMerge through [[type-propagation-on-in-place-socket-retype#Control-driven socket swaps]]. This spec defines the shared helper that removes cables before a node hides or deletes its sockets, the ordering requirement callers must follow, and the narrow set of sanctioned direct callers.

Many nodes modify their own sockets at runtime: a mode or op switch hides inputs, a variadic row is deleted, or a formula variable or side socket disappears. Whenever sockets are about to disappear, any cables attached to them must be removed first through a single shared helper ([[engineering#One declaration per fact]]).

## The helper

- **Files:** `dropInputCables` and `dropOutputCables` are defined in `components/cablePrune.ts`.

`dropInputCables(nodeId, gone)` removes every cable wired into the specified input sockets of a node.

- **Socket selection:** The `gone` argument accepts either a list of socket keys or a predicate function evaluated on each input. A predicate is simpler when a mode switch hides multiple inputs at once, checking whether each input remains visible in the new mode and pruning all others.
- **Owning editor resolution:** The helper operates on the editor that owns the node (`getOwningEditor(nodeId)`) rather than the currently active editor. Reconcilers that run during computation (such as Computed Column, Report, or a direct card's `coreWatched()` like Template) can execute for a main-canvas node while a composite drill-in is open, or vice versa. `getOwningEditor` also walks closed composites' internal editors recursively so nested nodes resolve at any depth.
- **Safe removal:** The helper filters matching cables into a separate list first (`getConnections()` already returns a fresh array) and then awaits each `removeConnection` call sequentially.
- **Async ordering:** Because `dropInputCables` is asynchronous, callers must await it before mutating the node's sockets.
- **Undo grouping:** Because undo is snapshot-based and debounced (`flowHistory.schedule`, 400 ms), the pruned cables normally land in the same undo step as the edit that removed the sockets.
- **Output counterpart:** `dropOutputCables(nodeId, gone)` provides the identical behavior on the output side for op switches that remove output sockets, matching cables by `sourceOutput` instead of `targetInput`.

Tests: `closedCompositePrune.test.ts` verifies that a node inside a closed composite (including nested composites) resolves to the composite's internal editor so pruning removes its cables.

## The ordering rule

Callers must always prune cables **before** hiding or removing the corresponding sockets:

1. The caller determines which input keys are about to disappear.
2. The caller awaits `dropInputCables(node.id, keys)`.
3. The caller hides the sockets or calls `removeInput`, then triggers a re-render.

```mermaid
flowchart LR
    k["which input keys<br>are going away?"] --> d["await dropInputCables<br>on the owning editor"]
    d --> h["then hide or remove<br>the sockets"]
    h --> r["re-render"]
    h -.->|"never first: a live cable<br>into a gone socket"| bad["an invisible wire"]
```

A cable referencing a deleted socket is unsafe, and a cable remaining on a hidden socket creates an invisible wire.

## An input that changes its meaning

A mode switch may rename an input only where whatever was wired in still applies, such as "Daily demand" becoming "Weekly demand". Where the new mode asks for a different quantity, it is a different input under its own key, and the old cable never feeds it. The old input is pruned if the mode removes it, or stays in place, dimmed and unread.

- *Why:* a cable kept through a change of meaning answers the wrong question without an error. An order quantity of 28 read as a max stock of 28 would cap the stock at one order, so Inventory Simulator keeps `Order quantity` and `Max stock` as two inputs ([[inventory-pack#Inventory Simulator]]).

## Who must use it

The pruning rule applies to node classes and pack code as well as UI components; for example, Computed Column's side-socket reconciliation runs inside a node class. An automated source check scans every file under `src/graph/components`, `src/graph/nodes`, and `src/graph/packs` and fails on any direct `.removeConnection(` call outside a sanctioned allowlist. A companion check fails if any sanctioned file no longer exists or no longer calls `removeConnection`, preventing the allowlist from going stale.

The sanctioned direct callers each serve a distinct purpose that differs from single-side socket pruning:

| File | Why it calls `removeConnection` directly |
|---|---|
| `components/cablePrune.ts` | Implements the shared helper itself. |
| `nodes/composite.ts` | `restoreInternal` clears the entire internal graph before rebuilding it on undo restore, which is a full teardown rather than a prune by input key. |
| `components/ConnectionDialog.tsx` | Deletes one user-selected cable (and, during an edit, the cable being replaced). |
| `components/shapeMode.ts` | The List / Grid switch (Interpolate, Smooth, Convolve, Integrate) replaces the entire socket set and prunes inputs and outputs together. |
| `components/expressionEdit.ts` | The Equation prune clears both directions because a variable owns an output socket as well; Expression and LAMBDA already use the helper. |

Any new direct caller must add its justification to the sanctioned list in the test suite.

Tests: `sourceInvariants.test.ts` verifies that no file under components, nodes, or packs calls `removeConnection` outside the sanctioned list, and that every sanctioned file still exists and still calls `removeConnection`.

## Why one helper

Previously, eleven hand-rolled copies of the pruning loop had drifted apart, including one inside a node class (Computed Column's side-socket reconciliation) that a components-only check could not catch. Those copies disagreed on critical details: some snapshotted the connection array while others mutated it during async iteration, and some failed to target the owning editor during composite drill-in. Consolidating them into one helper enforces both the safe iteration pattern and the prune-before-remove ordering rule in one place.
