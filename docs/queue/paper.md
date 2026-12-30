# Paper

Items in the specs, the docs, the decision tree and the scripts. Several runs at once, on different pages or tools. The lines are in [the playbook](../../playbook/README.md) § Lines; what waits on the
author is in [`needs-author.md`](../needs-author.md).

## The decision tree

### Where the code or a spec has moved past a leaf (found 2026-12-02, checking every spec against the tree)

- [ ] **[[C23]] calcModes lacks the Delayed Pass exception** (`tree/specs/computation/compute-pass.md` names it and what would remove it); and
  [[C130]] rustCore says only the UI stays TypeScript, where [[E18]] portWhenWorthIt keeps layout, vault and YAML code
  there.
  *Ready: C23 and C130 are ring C and not ratified, so an agent may write both exceptions in; no answer changes (`Chain: triage`, 2026-12-28).*
- [ ] **[[C59]] byteStringOrder**: interface lists (menus, the Navigator, the popup's column sort) keep a locale order,
  an exception written only in `tree/specs/computation/frame-verbs.md`.
  *Ready: C59 is ring C and not ratified, so an agent may write the menus' exception in; no answer changes (`Chain: triage`, 2026-12-28).*
  *Vault Folder's row order is in [`needs-author.md`](../needs-author.md) § Answer, Obsidian and TaskNotes.*
- [ ] **Rules living only in spec prose that may want leaves**: one name per node on every surface (`tree/specs/canvas/add-menu.md`,
  credited to B16), a name in capitals is a function you can type (`tree/specs/computation/formula-language.md`), text is always well-formed
  with a lone surrogate read as U+FFFD (`tree/specs/computation/rust-core.md`), and a pie draws one series (`tree/specs/computation/chart-figures.md`).
  *Ready: `docs/dte.md` § What is a leaf and what is a spec (agent-made; the playbook doesn't rank it) says which of these become leaves, and a ring C leaf is an agent's to add (`Chain: triage`, 2026-12-28).*

## Formulas and functions

- [ ] **Basis 1 for the one-period security functions, to settle with Excel** (2026-12-10): ACCRINTM, INTRATE, RECEIVED, YIELDDISC, DISC and PRICEDISC now take actual/actual's year as YEARFRAC does, the mean of the years spanned (`actual_year_days`). DISC's Excel records bear it out (365.25 over 2026-05-28 → 2033-05-29); no record tells it from the old year-from-settlement rule for the others. Put a case across a 29 February inside one year (2027-06-01 → 2028-05-01: 365.5 against 366) for each in the next round trip.
  *Adding the cases is ready. Running them in Excel is in [`needs-author.md`](../needs-author.md) § Do, Formulas and functions (`Chain: triage`, 2026-12-28).*

## Engine and tooling

- [ ] **The MCP server and `solenoid edit`, second pass** (found 2026-12-30 by the `tests` chain; `scripts/mcp.ts`, `scripts/edit-graph.ts`;
  [[mcp-server]]):
  - Rows left out are told as done. The person set a cell of `S` since, so an `add` to S is left out, and the answer says both "Left out: your
    change to S" and "S: 1 row added at the end" (`edit.rows` in `editGraph`).
  - `rows` with both `row` and `where` follows `where` and says nothing of `row`: `{"row": 2, "where": {"Region": "West"}, "to": {…}}` changes every West row
    and not row 2.
  - `run_graph` with a `file`, `cards` and `set` on a Slider is refused ("value is a number, so write value=5"), since `set` is sent as text; without
    `cards` the same `set` works.
  - A named card too long to send answers its first rows under "Name a card in out for all of it", which is what was done. The spec says it is refused.
  - An undo is refused when the graph had a fault before the edits that the edits mended, and the person has gone on since: the old fault counts as
    a new mistake.
  - `--access` naming a link that points into the graphs folder, at a file not there yet, starts. The person has to make the link.
  - The spec says a refused rename is tried for two seconds and then fails with that reason. It is tried for one, and then the file is written in place.
- [ ] **The function records name backlog lines by number** (`docs/backlog.md:83` and five more in
  `scripts/function-records/plans/text.ts`). The numbers were already wrong before the sort (line 83 was about blocked
  functions, not the records' `mode` groups), so any edit to the backlog breaks them. Name the item's title instead.
- [ ] **Function records for every family** ([[function-records]], `tree/specs/computation/function-records.md`): Text is organized (records, ledger, grid, workbook); the ten other families are drafts (`harvest.json` lists each one's undecided mentions, held-back cases and functions without a baseline). Excel has answered 65,474 cases (rounds 1 to 5, `fixtures/functions/excel/functions*.xlsx`, 2026-12-10), and every one is accounted for (2026-12-10): 60,645 the same as Solenoid's; 4,037 different on purpose, each verdict naming its reason (1,352 blank, 1,155 text, 918 date, 307 scope, 87 convention, 69 logical, 54 error, 48 shape, 47 type) and citing the leaf or spec section that decides it (§ Explaining a difference); 355 extending Excel (Solenoid answers where Excel has none to give), 435 Excel's engine can't test (the REGEX functions this Excel lacks, cases too large or recalculating, each saying why), and 2 bugs citing their backlog line (regex recursion and branch-reset groups); none unexplained. 406 are left out of the workbooks, each with its reason in the generator's report. Open: the drafts' families; a new superset case (Solenoid answers, Excel refuses) is reviewed before the superset rule counts it.
- [ ] **What a function does with a unit is unstated** for most functions (unit-flow.md's "any other function" row): each record's unit probes extend Excel (Excel can't hold a unit), answered by unit-flow's general rule until a function's own rule says more.
- [ ] **Name the behind-the-scenes processes** in `docs/glossary.md`, as LayoutFx and VaultBridge are: the Pass (one recalculation), the Dimension Pass, the Rebuild, the Error Guard, and candidates such as the Reader and the Formatter. "Plan" alone has five meanings today.
- [ ] **Headless runner as a pipeline step** (author 2026-10-28, pitch: "build the model visually, run it from a script, feed any dashboard"; `out-of-scope.md` §1/§5/§11 keep it a step, not a dashboard backend or server). `npm run build:cli` makes dist-cli/ (Node only): one `solenoid` command with `guide`, `cards`, `validate` and `run`, so an agent or a script builds and runs a graph with no checkout; a vault folder filtered and grouped answers in half a second. Left: a check of Script and the file and network connections under plain Node, and one example (a seed + a scheduled GitHub Action publishing JSON a dashboard reads). No serve or watch mode.
  *Publishing is in [`needs-author.md`](../needs-author.md) § Do, Engine and tooling (`Chain: triage`, 2026-12-28).*
- [ ] **A desktop extension (`.mcpb`) of the MCP server, only if the plugin falls short** in the Claude desktop app ([[mcp-server#The Claude plugin]]; the author's account has Chat and Cowork merged, 2026-12-30). It needs a manifest, folder pickers for `--graphs`, `--vault` and `--data`, and a try inside the app, whose own Node must take `--permission` and be startable from `process.execPath`.
- [ ] **No written recovery for a failed release build**: a flaky run is "Re-run failed jobs" on the tag's run; a code fix is delete the tag, fix on develop, merge, re-tag. Write it beside the release paragraph in CLAUDE.md.
  *Ready: it writes down steps that exist; no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*
