---
aliases: ["Addressable model"]
tags: [spec, documents]
---
<!-- [[B16]] oneFormulaSurface -->

# Spec: Addressable model

Serves [[B16]] oneFormulaSurface. This spec defines node **names**: the stable, user-editable identifiers used whenever one part of a document references a node. The text form's grammar and round-trip rules live in [[save-format]].

## Names and ids

- A node's name is separate from its runtime `id`. The loader mints a fresh random `id` on every load (using `idMap` inside `rebuildGraph` to map saved ids to live ones), so nothing that persists across reloads may rely on an `id` remaining stable.
- A node name must match the identifier pattern `^[A-Za-z_][A-Za-z0-9_]*$` and must be unique within its document.
- Each newly created node receives a default name from a per-type counter: the class name without its trailing `Node` suffix, followed by `_` and the next unused integer (such as `Filter_1` and `Filter_2`). Users can rename any node, and each rename is validated for uniqueness and identifier syntax.
- A valid rename releases the node's previous name. Attempting to claim a name that is already taken or fails identifier validation leaves the node's current name unchanged.

Tests: `nodeNameStore.test.ts` verifies that claiming a new name releases the old one and that taken or invalid claims preserve the current name.

## The label is not the name

- A node's `label` is a separate per-instance display field that persists across saves.
- Note, Group, Image, SVG Picker, and Presentation cards allow direct editing of `label`, but `label` is never an addressable name and nothing resolves references through it.

## The text form addresses by name

- The text form (one node per line) is a second representation of a document alongside the canvas and the JSON save.
- Every reference in the text form—both on node lines and in the JSON sidecar—addresses nodes by name rather than by `id`.
- The grammar, line ordering, canonicalization, sidecar schema, and round-trip behavior are specified in [[save-format#The text form]].

Tests: `textForm.test.ts` verifies that every connection survives a text-form round trip addressed by name.
