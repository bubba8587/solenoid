# Site

Items on the website and the demo video. One run at a time. The lines are in [the playbook](../../playbook/README.md) § Lines; what waits on the
author is in [`needs-author.md`](../needs-author.md).

## Site and demo video

### Site (the five pages share `landing/siteNav.tsx`; see architecture.md)

- [ ] **Tagline "node graph calculator" in the site copy** (author 2026-10-04, aligned during the copy pass): it is only in
  the README today; the planned domain (solenoid-ngc.com) carries its initials, the copy spells it out, never "NGC".
  *Ready: the author's words, 2026-10-04 (rank 3), as the item records them. No page of the site says it yet (`Chain: triage`, 2026-12-28).*
- [ ] **Site review (2026-11-12, from screenshots of the live site), remaining:**
  - **Examples:** the "What's new in 1.4" tile is stale at 1.6.1; the thumbnails are whole graphs too small to read. Add
    a line under each tile, or crop the thumbnail to the card that matters.
  - **Obsidian page copy:** "turbocharges" reads as stock marketing; "Knap + Reports" is named without saying what Knap is.
  *Ready: what's left is a stale tile, thumbnails and wording, which `DESIGN.md` § 7 covers (rank 4 at most). "turbocharges" is already gone from the page (`Chain: triage`, 2026-12-28).*
- [ ] **Finish the landing/Obsidian scene rebuild.** Feature scenes are real canvases (Obsidian
  hero `LiveGraph`, `VaultTableScene`, `LocalFileScene`, `NoteImportScene`, `TaskNotesScene` on the
  demo API fake). Still hand-built DOM/SVG: the Presenter scene (landing) and the Obsidian page's
  bridge + Plan vignettes — none maps to a single locked pass.
  *Ready: B3 sameNodeEverywhere (rank 1, `ratified_by: the author`): the site uses real cards, not mockups. `ObsidianPage.tsx` still draws its flow and plan scenes by hand; no Presenter scene is left on the landing page (`Chain: triage`, 2026-12-28).*

### Demo video (`assets/video/`, the `demo-video` skill)

- [ ] **Re-film the `types` and `units` scenes**: `scripts/demo-video/scenes.mjs` now builds Value Inputs, and the units scene's input FCs merged into the inputs' own units.
  *Ready: the scenes are built, and no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed). Your review of the finished film is its own item (`Chain: triage`, 2026-12-28).*
- [ ] **Re-film after 2026-09-29's UI changes:** type icons on every type toggle and column header, the narrower
  Cast card with its Separators, the 4-decimal number display, palette-following Add menu tints and neutral accents,
  card sections and the liquid fold, the Edit Frame / Edit Table buttons.
  *Ready: it films what already changed, and no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*
