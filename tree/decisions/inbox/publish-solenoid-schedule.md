---
title: "Publish the Schedule engine as a public Rust crate on crates.io"
proposed_ring: C
ask: human
made_by: ai
by: Claude
date: 2026-10-26
parents:
  - "[[C69]]"
---
## Decision

Publish the Rust scheduling engine behind the Schedule card as an open-source MIT crate on crates.io under the name `solenoid-schedule`, starting at `0.1.0`. Today it lives only inside this repository; publishing makes it installable by any Rust project.

## Why

The crate is self-contained and the name is available, but publishing to crates.io is permanent and requires your crates.io account token and version commitment.

## What ratifying means

- **Lean:** Wait until there is external demand; nothing is lost by holding off.
- **Ratify:** Prepare the crate metadata and run `cargo publish` with your account token.
- **Reject:** Keep `solenoid-schedule` internal to this repository.
