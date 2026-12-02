# Decision provenance — DTE

This repo tracks the *why* behind its code as a **DTE** (Decision Tree Engineering)
tree. The tool is vendored at `tools/dte.py`
(one file, stdlib Python 3.8+); run `python3 tools/dte.py --help`.

**DTE's own rules are vendored, not duplicated here.** The canonical DTE spec, agent
protocol, overview, adoption guide, walkthrough and a render of DTE's own tree live in
`dte-rules/SPEC.md`, `dte-rules/PROTOCOL.md`, `dte-rules/README.md`, `dte-rules/ADOPTING.md`,
`dte-rules/WALKTHROUGH.md` and `dte-rules/DECISIONS.md`, written by
`python3 tools/dte.py vendor --from <a DTE checkout> --dir dte-rules`, which also refreshes
`tools/dte.py` itself. The copy is plain upstream DTE 0.2: `tools/dte.py` is never patched here; a
change the tool needs goes to the DTE repo and comes back by re-vendoring. Read them before
creating or changing decisions. Do NOT re-create DTE's own format/protocol/usage decisions as
leaves in this tree; this tree holds only Solenoid's own decisions. (`dte-rules/` is
`.dteignore`d — its `dte:` tokens belong to DTE's tree; note it describes DTE's OWN rings
A/B/C, which are not Solenoid's rings below.)

**The tree is the one home** (DTE A2 nothingUndecided, B39 vendoredRules). Solenoid's product calls live only as
leaves, never in a separate rules document; code, tests and docs point at the leaf instead of
restating it, and a doc that only restates decisions is deleted. A leaf's short name lives in
its `aliases` (the first alias is the name), so `python3 tools/dte.py find shareImpl` finds it,
a citation may read `[[<ID>]] shareImpl`, and the tool prints a leaf as `ID name: title`.

`tests/graph/rules.test.ts` guards the leaves: every MUST is cited from a test or labels its
debt `*Unenforced:*`, names are unique, owner ratifications match the owner-kept
`OWNER_RATIFIED` list, every `[[ID]] name` pair matches the leaf's name, and `validate` and
`coverage --check` pass.

## Solenoid practice

DTE's rules govern how the tree is kept. These are the habits Solenoid adds on top; none is a
leaf, because none is a product call.

- **Author-ruled means ratified** (DTE A3 provenance, B59 provenanceFields). A leaf binds as the author's
  ruling only when `ratified_by` names the author. An agent sets it only on a direct instruction
  naming the leaf ("ratify Z7 for me please"), never inferred: the author agreeing with a proposal,
  choosing an option, or saying "go with it" ratifies nothing. Something the author said once, a quote
  in a Why, or an agent's confidence about what the author meant confers nothing; an unratified leaf
  binds as the working agent's inference and is open to question on those terms. The owner keeps
  `OWNER_RATIFIED` in `rules.test.ts`; on that direct instruction the agent ratifies and adds the ID
  there in the same commit.
- **A Why is the plain reason for the call** (the author's ratified leaves are the model). One or two
  sentences a person would say out loud: why this is the product we want ("it's nice to have groups
  that take up a lot less space", "there's no good reason to have two versions of a function"). It
  may lean on the parent, but only downhill: we want the parent, so we want this ("the vault belongs
  to the user, so a write changes only what it targets"). It never runs uphill, piling up specifics
  that make the parent look right; the parent has its own Why. A parent that doesn't lead to the call
  is usually the wrong parent. Not history or a past incident, not a restatement of the mechanics;
  those belong in History or the spec.
- **Rules hold without memory** (DTE A7 autonomy, B19 privateMemory). No session remembers the last, so a rule that
  governs the code is written once, derived rather than transcribed, and enforced by a test.
- **An unenforced MUST is labeled.** A leaf with a MUST is cited by the test that enforces it, or
  its Consequences carry an `*Unenforced:*` line saying why it can't be checked; a bug fix ships
  with the check that would have caught it. The leaf never names its tests. `rules.test.ts` pins
  the labeling; whether a citing test truly enforces its MUST is a reader's job. DTE 0.2 makes it
  a rule too (DTE B46).
- **Exceptions live under their rule** (DTE B35 refinementsAreChildren), each naming the
  condition that would remove it. An exception no condition could remove means the rule was
  written wrong.
- **Spec first** (DTE B8 recordWhenDecided, A8 threeLayers). A new subsystem, naming law,
  declaration format or many-file sweep writes down how it works in its spec before the code lands.
  Ordinary work needs no spec edit beyond what it changes, and no work needs a new leaf (below).
- **Comments are the last resort** (DTE B38 commentsMigrate). The policy is
  `tree/specs/floors/engineering.md` § Comments.
- **A spec draws its mechanisms.** A flow, a decision chain or a shape the prose describes gets a
  Mermaid block beside that prose (flowcharts mostly, plain text, so Obsidian renders it with pele,
  the renderer MermaidView uses). The prose stays the spec; a diagram that disagrees with it is the
  one to fix. `specDiagrams.test.ts` renders every block and keeps `[[` out of them.
- **Leaf frontmatter is lean.** No `confidence`, `status`, `supersedes` or `superseded_by`: retiring deletes the file and the RETIRED ledger records the successor, so the fields only repeated it. Every leaf carries a `uuid` (a time-ordered UUIDv7, after its `id`): the readable id stays what people cite, and the uuid tells two leaves apart when separate branches mint the same id, so a rebase or merge can renumber one instead of colliding. `dte new` and `dte place` write it, `dte upgrade` backfills a leaf without one, and `validate` requires one, unique (DTE B58 uuidIdentity).
- **Triage: a leaf the code breaks.** DTE has no word for a rule the code doesn't keep yet, so Solenoid uses its own. The leaf gets an `*Unenforced:*` bullet under Consequences saying what the code doesn't do, and `docs/backlog.md` § Leaves the code breaks lists every such leaf, highest stakes first. An agent that finds a gap adds both and carries on; it doesn't stop to ask. When the code catches up, both go.

## Wikilinks

Solenoid writes every citation as an Obsidian wikilink, `[[C25]]` or `[[C25]] firstClassUnits`, and
the link fields of a leaf (`parents`, `conflicts_with`) as quoted
wikilinks, `parents: ["[[B7]]"]`. The author opens `tree/` as one Obsidian vault holding `decisions/` and `specs/` (its `.obsidian/` is ignored; the tool finds the decisions through `decisions = tree/decisions` in `dte.cfg`), and each node's lineage, its
supersessions and every doc that cites it are followable links, backlinks and graph-view edges.
`links = wikilink` in `dte.cfg` is what makes the vendored tool write this form; it reads the
upstream `dte:ID` token as well, so the vendored spec below is still accurate about upstream and
only its citation syntax differs here. Code files are invisible to Obsidian, so their `[[ID]]`
lines serve the tool alone. Titles are double-quoted: the `name: summary` convention puts a
colon in them, and Obsidian rejects the whole property block when the YAML is invalid
(`fm_str` quotes on write). The parser also accepts Obsidian's
rewrites of a leaf's properties (`null` as empty, block lists, reordered keys), and a
ratification made in the working tree does not fail the human-held check, because the leaf
at HEAD was not human-held. Specs are
Obsidian notes too: a front matter with the spec's title as an alias and a `spec` tag, and
wikilinks to other specs by file name.

A leaf's `aliases` carry its name, so `[[branchModel]]` resolves and the link
autocompleter offers names. The tool counts a citation only by ID, so write `[[C25]]` in code and
docs and use the alias when browsing. `tree/decisions/DTE.base` is the tree as Obsidian Bases views:
Outbox, Unratified, Contested, Inbox, All leaves. Obsidian's `aliases`, `tags` and `cssclasses`
are known fields to the tool.

## Inbox notes: written for a quick yes or no

The author decides inbox items without the code in front of them, and is not an expert in every
area, so a note carries everything the decision needs in plain words (author 2026-10-26):

- **Title:** the choice as one plain sentence about the app, the way a user would say it.
- **Decision:** what would change, with one concrete example of what you'd see before and after.
- **Why:** the problem in one or two sentences. No file paths, function names, leaf IDs or
  internal terms; a term the decision can't do without is explained in passing.
- **What ratifying means:** the recommendation first (**Lean**), then **Ratify** and **Reject**,
  each as what the author would notice in the app afterwards. Name any real cost or risk.
- Under about 150 words. Detail an agent needs later goes in the backlog or the spec, not here.

## Outbox: edits made in the vault

The inbox is how an agent hands a decision up to the author. The outbox is the other direction:
whatever the author designates in Obsidian is a work list, and **every agent session starts with
`python3 tools/dte.py outbox`** (validate prints `OUTBOX (n)` too). Three signals, no watcher, and
never a bare diff: an anonymous edit cannot be told from an agent's own unfinished work, and validate
already lists changed leaves. An edit the author wants looked at gets a `#ask` beside it.

| The author does | The agent does | Clear it with |
|---|---|---|
| Drops or writes a note in `tree/decisions/outbox/` | Reads it. A decision becomes `dte new` (or an inbox item if it is above the agent's ring), a correction becomes an edit, a question gets an answer in chat | `dte outbox --done <slug>` (deletes the note) |
| Tags a leaf `ratify` (Properties pane) or types `#ratify` in its body | `dte ratify <ID> --by "the author"` (drops the contest record; History stays as the activity log), then moves the ID into `OWNER_RATIFIED` in `rules.test.ts` | `dte outbox --done <ID>` (strips the action tags) |
| `retire` | `dte blast`, then `dte retire <ID> --by <agent> --authorized-by "the author"`, fixes the orphans | same |
| `contest` | `dte contest <ID> --again`, builds the alternatives, records the verdict, reports | same |
| `ask` beside a question or comment | Answers in chat; if it changes the leaf, makes the change and adds a History line | same |
| Types a name into `ratified_by` in the Properties pane | `dte ratify <ID> --by "<that name>"` so History records it, then the `OWNER_RATIFIED` move | clears itself |

`tree/decisions/README.md` is the vault-side cheat sheet (pin it in Obsidian); the loader never reads it as a leaf.

The author's word is the authorization (B25): an outbox item is acted on and reported, never
re-asked. When acting on it touches a human-held node or one above the agent's ring, the agent
sets `authorized_by` to the author.

## Solenoid's rings

- **A — core goals of the delivered product** (owned by the author; only the author
  ratifies A). A means is never A: Excel parity and type/unit honesty serve A1, so they are B.
- **A** also holds Excel parity (A5) and the deliberate divergences from Excel (A6), placed
  there by the owner on 2026-09-17.
- **B — high-level strategy** that helps deliver A: pre-alpha break-freely (B7), the Obsidian bet (B1),
  web-vs-desktop (B2), the same node everywhere, marketing included (B3), one card per concept
  (B11), lossless saves (B12), the AI layer (B13), a lean core plus packs
  (B15), one function set on two surfaces under A5 (B16), the typed value model under A6 (B17), working well on phones and tablets (B20).
- **C — the product calls under each strategy** and the roots of each family (socketLattice,
  arraySemantics, firstClassUnits, calcModes, shareImpl);
  **D, E — the calls that refine them**. How the code carries a call out is spec content, at any
  ring. `python3 tools/dte.py tree --under B17` shows one family.
  A rule that constrains a whole class of files (no component computes; a node's class name is
  its saved type) is NOT cited from every member: it lives in the class's floor spec
  (`tree/specs/floors/components.md`, `tree/specs/floors/engineering.md`, `tree/specs/floors/node-classes.md`, `tree/specs/floors/spec-prose.md`, `tree/specs/floors/stores.md`) whose header carries a
  `covers:` glob, and blast runs leaf → spec → the files built to it. A file's own header cites
  only what is specific to it; a file with nothing specific has no header at all.

Authority (`dte.cfg`): **A:human, B:orchestrator, C+:subagent**. The map binds agents, not the author.

**Ask your ring.** Before the first task in a session that works under a leaf (building, fixing,
editing a spec or a leaf; nearly everything but answering questions about the repo), a top-level
agent asks the author which ring it operates at, unless the author already said. Until the author
answers, and in a run nobody watches (a scheduled routine), it works at C: it builds and fixes under
leaves freely, and anything that would change a B leaf or above goes to the inbox
(`tree/decisions/inbox/`) with the question in chat. Every subagent works at C or deeper, never
the spawner's ring: `python3 tools/dte.py brief C` heads its instructions and `DTE_RING=C` is set in its
environment, as `dte-rules/PROTOCOL.md` § Your ring says. `validate --as <ring>` runs at the ring
actually held.

## What is a leaf and what is a spec (the author's test)

A leaf is a product call a person could make: the author could read it, choose otherwise, and
something the user sees would change (the author, 2026-09-24). It is written in plain words, with no
code terms, and it may carry a MUST. "Could someone reverse it and would something break" is not
enough on its own: a load order or a wrapper order passes that and is still mechanics (the
retired E8 is the example). The many small,
similar technical choices that fall out of a leaf are spec content: fluid, edited freely, with
git history as their governance record, like code. Formula.js divergences are the worked
example: nobody decided "do not diverge from Formula.js"; the decision is Excel parity
([[A5]] excelParity, `../tree/specs/computation/excel-divergences.md` § Excel's answer, pinned), and the per-name evidence is
`tree/specs/computation/excel-divergences.md`. One decision may govern several things when turning it off
for one would break the others; do not split those, and do not merge things that were ever
reversed independently.

**A new feature is never a new leaf** (the author, 2026-11-10). Building a card, a view, an option, a
target or any other feature, and every choice in its design (what it shows, how it matches rows,
what it does when something is missing, where it sits), goes in its spec and in the backlog line that
asked for it, never in a leaf. That the author asked for the feature is the whole authorization.

A leaf is added, without asking, when a product decision is made. That usually comes one of two ways:
the author overrides conventional wisdom (Solenoid does a thing differently from Excel, Obsidian or
the usual app on purpose, and says so), or an agent asks the author a genuinely contested question
with high stakes and the author answers it. The leaf records that call; the feature it shapes still
lives in the spec. Otherwise the tree is touched only when the work changes what an existing leaf
says, by extending that leaf. Where PROTOCOL.md says "a choice no leaf explains … is a new decision",
Solenoid reads it as a decision for the spec unless it is one of those calls. When unsure, it is spec.

## Coverage and the exclusion store (`.dtecoverage`)

`python3 tools/dte.py coverage` is the adoption gauge, and 100% is the target. It is reachable
only because an artifact that cites nothing BECAUSE no decision governs it is listed in
`.dtecoverage` under the reason it needs none: a `why:` line opens a group, the globs under it
(`.dteignore` syntax) belong to it. Thirteen groups today, covering toolchain and CI configuration, licenses
and reader on-ramps, queues and history, fixtures and sample
data, dev tooling, stylesheets (a stylesheet implements DESIGN.md), and seed documents (JSON cannot
cite). An excluded file is still
scanned, so one that cites anyway counts as cited; a glob matching nothing is reported as stale;
A spec's header may end with `covers: <globs>` (the `.dteignore` syntax): every file it matches is
built to that spec and counts as cited through it, `dte show <ID>` lists them as "via" the spec, and
`dte blast <ID>` lists them under "Built to". That is how a class-wide rule reaches its class without
a citation per file (the author's ruling, 2026-09-18: a component is built to a spec, not to the
tree). A `covers:` glob that matches nothing is stale like an exclusion. `coverage --excluded`
lists the files under each reason; `coverage --check` exits 1 below 100%, with a stale exclusion
or a stale `covers:` glob, and `rules.test.ts` runs it (with `validate`) so a push cannot regress
it. Coverage reached 100% on 2026-09-18 (1230 artifacts, 301 excluded). Everything not listed is
expected to cite, so a new file either cites or is a claim in the store. Adding a group is a claim
that a whole class of files needs no decision: say why in the `why:` line, and if the reason is
"not swept yet", that is not a reason.

## Everyday use

- Cite what you build: `python3 tools/dte.py cite <file> <ID>` (line-level by hand when a
  block's reason differs from the file's).
- `python3 tools/dte.py trace <path>` — why does this file exist, up to the core?
- `python3 tools/dte.py blast <ID>` — what does changing this decision touch?
- `python3 tools/dte.py tree` — the index; `show <ID>` for one node; `coverage --check` — the gauge
  (100%, pinned by `rules.test.ts`; `.dtecoverage` above holds what needs no citation).
- Before you finish: `python3 tools/dte.py validate --as <ring>` must print `OK`.

## Feedback

A problem with the tool or the rules goes to the DTE repo, never into a local patch of
`tools/dte.py`; the fix reaches Solenoid on the next `vendor`.
