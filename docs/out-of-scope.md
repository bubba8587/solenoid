# Out of scope — the standing NO list

> **STATUS: DRAFT — not ratified.** The author has not reviewed/approved this list
> (2026-07-02). Treat every entry as a *proposal*, not policy: do not cite it to
> reject work until the author has been through it. The four tests and the
> Alteryx-pattern distinction are the parts most likely to survive review intact.
> Nothing here is owner-ratified (only an owner-ratified decision leaf carries that standing; see `docs/dte.md`); every
> "stay out" below is the agent's inference until the author marks it. **Where the author
> HAS spoken, the section says so and the author's word is the line** — §4 (Script,
> 2026-08-28) and, as of 2026-09-01, test 3 / §3 / §11 (accounts, cloud saves, multiplayer
> are IN: `v2.0/21-collaboration.md`).

Last in the series ([architecture](archive/future-directions.md) →
[features](archive/scope-features.md)). This one is the
**anti-roadmap**: categories Solenoid should stay out of, especially where a competitor
already owns the ground. Its job is to be *cited* — when a tempting feature comes up,
check it against this list before scoping it.

## The four tests

A thing belongs OUT of scope if it fails any of these:

1. **The incumbent is free or bundled.** Competing with Google Sheets, Power BI
   (bundled with Office), or GitHub on their home turf is unwinnable regardless of
   quality. Compete only where the incumbent is *expensive and structurally worse*
   (the Alteryx pattern: their whole product is one Solenoid primitive with a
   five-figure price tag).
2. **It requires arbitrary code execution inside the graph.** The entire trust thesis
   (typed, inspectable, pure, provenance-carrying) dies the moment a node can run
   arbitrary Python/JS. This is the Expression-cap decision, generalized.
3. **It requires running a service the author has not ordered.** (Author, 2026-09-01:
   accounts, cloud saves and multiplayer editing ARE ordered — `v2.0/21-collaboration.md`.)
   The test survives as a cost gate, not a wall: a hosted piece is in only if the file
   stays the product (the cloud holds the same document the disk holds), the client is
   local-first, and every hosted piece has an exit. Hosting that fails that bar — hosted
   compute, hosted apps (§7), a hosted BI portal (§1) — still fails here.
4. **It's a maintenance treadmill.** Anything whose value is "integrations with 300
   external systems" decays continuously and consumes the roadmap forever.

And the mirror test for what IS in scope: **inspectable, typed computation over data,
in a file the user owns.** If a feature strengthens that sentence, it's a candidate;
if it's orthogonal to it, it's scope creep even if it's easy.

---

## The list

### 1. BI dashboarding — Tableau, Power BI, Looker, Metabase, Superset
**Stay out because:** Power BI is effectively bundled into the Office estate;
Metabase/Superset are free open source. Their substance — pixel-polished viz,
row-level security, scheduled distribution to hundreds of viewers, semantic layers —
is a decade of work orthogonal to computation.
**The line:** Solenoid's charts exist to make *your model* legible (a Display with
pictures), and the report projection (scope #13) is a readable face of one document —
never a multi-source enterprise dashboard. Live monitoring (scope #3) watches *your
graph's values*, it does not become a BI portal.
**The author's word (2026-10-28):** a Dashboard node is in: one graph's values, charts and tables on a
full-screen board of rows, columns and stacks ([reports-and-notes](../tree/specs/documents/reports-and-notes.md) § Dashboards).
Multi-source dashboards, drill-through and viewer seats stay out.
**Tell-tale creep:** "can we add drill-through / viewer seats / a dashboard over another document?"

### 2. Being a database — Postgres, SQLite, DuckDB, Snowflake
**Stay out because:** storage, indexing, concurrent writes, backup, and durability are
solved, free, and enormous. A tool that computes over data must not become the place
data *lives*.
**The line:** Solenoid reads sources and (scope #9) writes results back — but the
system of record is always someone else's. The external-engine idea (future-directions
Bet 5) *points at* databases; it never reimplements one. Frame Input holding pasted
literals is fine — that's a literal, not a database.
**Tell-tale creep:** "persistent tables inside Solenoid", "indexes", "multi-user edits
to shared data."

### 3. Real-time co-editing — IN by author order (2026-09-01)
**The author's word:** accounts, cloud saves and multiplayer editing are on the 2.0 plan
(`v2.0/21-collaboration.md`, staged 0→3). The earlier "stay out" here was the agent's
inference; its one durable point survived as sequencing: the addressable model (Bet 2)
had to exist first, and it does — the CRDT is keyed by node NAMES.
**The line:** asynchronous review first (identified comments, sign-off, versions), live
multiplayer after; every client computes (no hosted compute); the document stays a file
that works offline and exports whole.
**Tell-tale creep:** multiplayer that only works online; a sync key that is not the
addressable name; server-side evaluation.

### 4. Notebooks / arbitrary code cells — Jupyter, Observable, Hex
**Stay out because:** a notebook cell is arbitrary evaluation with I/O, state between
runs and untyped results; it destroys every guarantee the product sells — purity, typing,
provenance, auditability, safety of shared files. It is the universal escape hatch, and
the whole point of Solenoid is that the escape hatch is where trust goes to die.
**The line (revised by the author 2026-08-28, [[B17]] typedValueModel, [[script-sandbox]]):** ONE node, **Script**,
is the bounded form — a single JavaScript function whose parameters are its inputs and
whose return value is folded onto the value model, typing itself by what it is. No I/O (a
sandbox worker with the network and storage doors removed), no state between runs, a wall
clock, and nothing leaves it that is not already a Solenoid value. It is a typed pure
function, not a cell: no Python, no packages, no second language. Frames and cubes flow
through it as rows of `{name: value}` objects, both directions ([[script-sandbox]]) —
still typed pure values, so §4's actual fears (I/O, state, untyped results) stay shut;
the verb engine remains the RELATIONAL surface (matricesInFormulas is about formulas). Extensibility beyond that stays *more
node types* (packs, composites — typed, inspectable). The report projection is a view of
the graph, not a notebook runtime.
**Tell-tale creep:** "let the script fetch", "a Python option", "share state between two
Scripts."

### 5. Workflow orchestration — Airflow, Dagster, Prefect, n8n, Zapier, Power Automate
**Stay out because:** retries, backfills, queues, distributed workers, cron
infrastructure, and (for the Zapier class) thousand-connector catalogs are two whole
industries. Fails tests 3 and 4 simultaneously.
**The line:** scope #9/#10 end at — *one graph, one machine, one trigger* (manual, an
alert edge, a simple interval, or an external caller invoking headless Solenoid). The
positioning is better anyway: headless Solenoid is **a step inside their pipelines**
(an Airflow task, a Zapier action), which makes orchestrators a channel, not a
competitor.
**Tell-tale creep:** "retry policies", "run history dashboard", "a second graph type
for jobs."

### 6. Connector catalogs — Fivetran, Airbyte
**Stay out because:** maintaining API connectors to hundreds of SaaS tools is the
purest maintenance treadmill in software; it has killed better-funded products.
**The line:** files (CSV/JSON), HTTP (the existing fetch nodes), and databases via the
external-engine seam. Everything else arrives as a file or through the user's existing
ELT. A pack may add a *specific* high-value connector someday; a connector *catalog*
never.

### 7. App builders — Retool, PowerApps, Appsmith
**Stay out because:** layout designers, component libraries, auth/user management, and
CRUD-app hosting are their whole product and a service business (tests 1 and 3).
**The line:** publish-as-form (scope #2) was ruled OUT entirely (2026-07-05,
`v2.0/README.md`). If it ever returns it stays literally "the graph's typed inputs as
fields, its outputs as results" — *generated from* the graph, never designed. No
canvas-of-widgets, no users table, no permissions.

### 8. Work-tracking databases — Airtable, Notion, Smartsheet, Monday
**Stay out because:** they're databases-with-views for tracking *things* (tasks,
assets, CRM rows) — a different job (storage + workflow) wearing a spreadsheet
costume. Fails tests 1, 2 (their automations), and 3.
**The line:** Solenoid computes; it does not track. Read-only projections over a computed table (Record Board, Calendar Heatmap, Form layout on Frame Input) stay on this side of the line because they do not turn Solenoid into a task tracker or append-only workflow database.
Edit Frame (2026-11-10, on the author's word) also stays on this side of the line: it keeps hand edits to
a table the graph computed, each one listed, and never holds rows of its own.

### 9. ML training platforms — R/SPSS, scikit-learn, DataRobot
**Stay out because:** training, tuning, and deploying models is its own universe, and
"AutoML inside a spreadsheet" is a gimmick against free notebooks.
**The line:** *Excel parity* stats (regression à la LINEST, distributions, the
Analysis-ToolPak tier) are in scope as nodes. The AI story (scope #19, in scope since
aiInScope) is Solenoid as
the **audit surface for AI-produced computation** — the cage, not the beast. An
LLM-as-column-transform node may someday pass the tests (typed in/out, inspectable,
validated by expectations); an ML *pipeline* never does.

### 10. Version control itself — GitHub, GitLab
**Stay out because:** branching, merging, hosting, and code review at scale are solved
and free.
**The line:** Bet 2 makes the file *git-friendly* (diffable text, stable identities) —
Solenoid rides git, it never reimplements it. Snapshots (scope #6) are in-file *value*
history ("what did the model output at Q2 close"), deliberately distinct from source
history, which belongs to git. No merge-conflict UI beyond "pick a side" pragmatism.

### 11. Hosted anything — a Solenoid cloud IS ordered (author, 2026-09-01); the rest stays out
**The author's word:** accounts, a cloud document library with versions and sharing, and
a sync relay for multiplayer are in (`v2.0/21-collaboration.md`). The architectural
principle this section always carried is now the design constraint on that work:
**nothing in the client requires the service** — a document opens, computes and saves
without an account; the cloud holds the same file; the relay is self-hostable.
**Still out:** hosted compute (every client computes), published forms as a service
(§7, scope #2 stays OUT), a hosted model registry or template marketplace (#55), and
scope #18's embeddable-engine platform (an identity fork, not chased). Publish features
that are not the cloud library still emit static artifacts or self-hostable pieces.

### 12. The A1 grid itself — Excel, Google Sheets, Grist
**Stay out because — and this is the subtle one:** Solenoid's founding bet is that the
**graph replaces the grid** as the model's structure. Embedding a real free-form
spreadsheet grid (per-cell formulas, A1 references) inside a node would be quietly
conceding that bet, and would put the product in direct feature-front competition with
free incumbents and with Grist (which already is "spreadsheet meets database").
**The line:** tables in Solenoid are *data* (typed columns, entered or imported) —
the popup grid is a data-entry/viewing surface. **Computation happens in the graph,
never per-cell.** The moment someone asks for "=SUM(A1:A5) inside the table popup,"
the answer is: that's a node.
**Tell-tale creep:** per-cell formulas, cell references, cell formatting-as-data.

### 13. Rich document editing — Word, Docs, Notion-style blocks
Already flagged at scope #13, restated as a standing rule: the report projection is
**arrangement of live blocks** (pins, notes, tables, charts). No rich-text engine, no
comments-in-prose, no pagination beyond print CSS. If it needs a toolbar with fonts,
it's out.

### 14. Decision science beyond weighted choices — chance trees, multi-period planners, nested ladders
The decision nodes choose among known options: weighted scores,
deal-breakers, limits, picks and chains whose later steps are known (with CPM scheduling and Simplex LP Solver as dedicated nodes). Out: choices under chance (probability-weighted
trees, expected value of information), planning across time periods (which quarter each project lands in, which
semester each course), and nested ladders (several picks inside each pick of another ladder). Each needs a model
the person can't check by eye; filter to one parent and run a ladder there instead.

---

## Why Alteryx is IN and these are OUT (the pattern, explicitly)

The Alteryx teardown (scope-features appendix) can look like it contradicts this doc —
"don't compete with incumbents, except that one?" The distinction:

**Compete where the incumbent's *product* is your *primitive*.** Alteryx's entire
offering — a node canvas of data verbs — is something Solenoid natively is; the
"competition" costs a seed file. Crystal Ball (Monte Carlo), Mathcad (units), Stella
(simulation) fit the same pattern: each is one planned Solenoid capability sold alone
at $1k–5k/seat.

**Avoid where the incumbent's product is *infrastructure you'd have to build*** —
storage engines, collab servers, connector fleets, hosting, viz platforms. There the
incumbent's moat is exactly the part Solenoid shouldn't want to build, at any price.

One sentence to remember: **Solenoid wins by being the inspectable computation layer —
everything that stores other people's data, orchestrates, or renders at enterprise
scale is someone else's product that Solenoid should plug into, undercut from below,
or ignore.** (The Solenoid cloud holds Solenoid documents — the same files — and nothing
else's data.)
