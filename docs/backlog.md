# Solenoid — Backlog

**Open items an agent can do, kept terse.** What waits on the author is in [`needs-author.md`](needs-author.md); the test
for which is which is in [the playbook](../playbook/README.md) § Where an item lands. When an item lands, delete its line: git history and the dev-notes digests are the
record. 1.6.2 shipped 2026-11-13; the next cut is proposed in [`1.7-plan.md`](1.7-plan.md). The structural arcs are
[`2.0-plan.md`](2.0-plan.md) and `v2.0/`; parked items with no plan, [`deferrals.md`](deferrals.md); ruled-out ideas,
[`out-of-scope.md`](out-of-scope.md); settled calls, the decision tree ([`dte.md`](dte.md)).

The items are in one file per line of work, so runs on different lines never hold the same file
([the playbook](../playbook/README.md) § Lines):

| File | What an item there has to change |
|---|---|
| [`queue/engine.md`](queue/engine.md) | The Rust |
| [`queue/shells.md`](queue/shells.md) | The desktop app or the Obsidian plugin |
| [`queue/site.md`](queue/site.md) | The website or the demo video |
| [`queue/app.md`](queue/app.md) | The app's TypeScript and styles, and no Rust |
| [`queue/tests.md`](queue/tests.md) | A test, which only the `tests` chain does |
| [`queue/paper.md`](queue/paper.md) | Specs, docs, the tree, scripts |

What stays here belongs to no one line: what nobody has sorted, the leaves the code breaks, the cards held back for the
author's review, and the dependency walk.

## Unsorted

An item nobody has placed yet. The `triage` chain empties this.

## Leaves the code breaks

Each line is a leaf whose rule the code doesn't keep yet. The leaf carries an `*Unenforced:*` bullet pointing here ([dte.md](dte.md) § Solenoid practice). Highest stakes first; delete a line when the code keeps the rule, and delete the leaf's bullet with it.

- [ ] **C25 firstClassUnits** (a temperature difference stays a difference): subtracting two °C or °F readings, and a spread over readings (STDEV, GROUPBY's), should give Δ°C or Δ°F. Today it gives K, and converting that to °C shows −263.15 °C. Needs Δ°C and Δ°F units that convert by scale and add back to a reading.
  *Waits on the author: it changes an answer. The question is in [`needs-author.md`](needs-author.md) § Answer, Units and formatting (`Chain: triage`, 2026-12-28).*

- [ ] **C25 firstClassUnits and C17 shareImpl** (a formula and its card agree about units; found 2026-12-22 in the 1.7
  review, in an Expression with united inputs; each fix moves an answer, so the author's word first):
  - `SIN(a)` with `a` = 30° answers −0.988, the sine of 30 radians, where the Trig card and a computed column answer 0.5.
    COS and TAN alike. And `SIN(RADIANS(a))`, the way around it, is `#UNIT!`. Lean: an angle converts to radians first.
  - A unit conflict in the condition of an IF, IFS or SWITCH (`IF(length > time, …)`) is dropped, and a branch answers.
  - A result whose unit can't be worked out (`PI()*POWER(w,2)*h`, an IF whose branches are ft and kg) comes out as a bare
    number in base units, meters for feet. Lean: `#UNIT!` naming what conflicts, and POWER carries its unit.
  - `MOD` of dollars by euros answers a number. QUOTIENT refuses it, as `/` does. Lean: MOD refuses it too.
  - Whatever is chosen, add the test that would have caught them: the same formula with united inputs through an
    Expression, a computed column and the card.
  *Waits on the author: each fix changes an answer. The question is in [`needs-author.md`](needs-author.md) § Answer, Units and formatting (`Chain: triage`, 2026-12-28).*

- [ ] **C100 chartIsAValue** (a Display carries a chart's own controls): a Display carries every control that belongs to a rendered chart object (`../tree/specs/computation/chart-figures.md` § Display), but the 3-D Surface's rotate and Home buttons live only on `SurfaceNode.tsx`. Give the Display the same buttons for a surface chart, writing `yaw` and `pitch` back to the upstream Surface node the way `recordNav` steps the upstream Record node. Then delete the spec's exception sentence. Also check the chart popup and Report embeds for other in-figure controls they drop.

## Gantt, Schedule and the cards hidden until their review (author 2026-11-04)

Choice Ladder, Gantt (card and Chart Builder target), Schedule and Earned Value are out of the menus ([[add-menu]]):
`hidden: true` in `nodeCatalog.ts` and `nodes/chartOptions.ts`, the `choice-ladder` and `product-launch-gantt` seeds
hidden. Saved documents still load them, and `whats-new` and `kitchen-remodel-tasknotes` still show Gantt and
Schedule. Each comes back once its review is done.

## Dependencies (walking them one at a time)

Last walk 2026-12-21 (held to 2026-12-14): every minor and patch in range taken, npm and all five Cargo lockfiles, Tauri 2.13 included (its crates moved to webkit2gtk 3 / gtk-rs 0.19; `linux_webview.rs` builds unchanged, since the 3.x bindings still stop at WebKitGTK 2.40 and the feature calls stay hand-declared). eslint 10 and puppeteer-core 26 taken the same day (below). Not taken: three r187+ (the motion player, unverified), `tsrs` 7.1.0 (too new for the hold).
eslint 10 runs only `plugin:lint`: the same 53 warnings as on 9, though three plugins inside `eslint-plugin-obsidianmd` 0.6 (Microsoft's SDL rules, `eslint-plugin-import`, `eslint-plugin-react`) still declare `eslint ^9`, so npm prints a peer override; their minimatch chain is the audit's last 4 moderates. puppeteer-core 26 (clicks scroll in and refuse a covered element, Shift applies to a typed character) checked on `shot-graph` (click, type, press, drag, popup), `prerender-site` (byte-identical) and `site-shots --thumbs`; the demo-video, motion and Obsidian-rig scripts weren't run.
`@xyflow/react` and `@xyflow/system` are both exact pins (13.1.0 / 1.0.2), matching the version `@xyflow/react` pins (the socket handle calls its `XYHandle`, the corner grip its `XYResizer`); bump them together, and diff RF's `HandleComponent` and resize control against the app's copies first. `magic-string` stays on 0.30 (the plugin build's pin; 1.x is a new major).
Crates wait a week (author 2026-11-12): `.cargo/config.toml` keeps Cargo from taking a crate version until it has been public for 7 days, when a lockfile is resolved (`cargo update`, a new dependency); the file names the override for a fix that can't wait. npm 10.9 has no such setting; a bump by hand takes the same hold with `npm install --before=<a week ago> <pkg>@<version>`, which resolves every package, transitive ones included, as of that date.

- [ ] **RUSTSEC-2026-0724 in `zbus` 5.19** (published 2026-12-27; Linux desktop build only: a stray message can cut the app off from D-Bus). Fixed in 6.0, which `tauri-plugin-opener` 2.7.3 and `tauri-plugin-single-instance` 2.5.5 don't allow yet. Either wait for them, or ignore this one in `deny.toml` with a date to look again.
  *Ready: no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed). The precedent is an ignore with a reason, removed when the fix lands (`deny.toml`, `1453e61f`, rank 5) (`Chain: triage`, 2026-12-28).*
