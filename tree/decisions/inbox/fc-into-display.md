---
title: "Remove the Format Controller card and move formatting onto Display"
proposed_ring: C
ask: human
made_by: ai
by: Claude
date: 2026-10-29
parents:
  - "[[C25]]"
---
## Decision

Value Input already sets display formats and units at the start of a chain. This decision removes the separate Format Controller card (and its docking behavior) and adds the same format controls to Display cards. Instead of docking a Format Controller onto an intermediate card, you set units/formats on Value Input at the source or on Display at the output.

## Why

Now that Value Input sets formats and units upstream and they propagate downstream, the Format Controller may no longer justify a separate card and docking UI.

## What ratifying means

- **Lean:** Your call — you held this to test source-side formatting first.
- **Ratify:** Display gains format controls, Format Controller and card docking are removed, and example graphs are updated.
- **Reject:** Format Controller remains alongside Value Input's built-in format controls.
