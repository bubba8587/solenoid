# Shells

Items in the desktop app (`src-tauri/`) or the Obsidian plugin (`obsidian-plugin/`). One run on each. The lines are in [the playbook](../../playbook/README.md) § Lines; what waits on the
author is in [`needs-author.md`](../needs-author.md).

## Risks: security and robustness

- [ ] **Desktop fs scoped to picked folders** (security review 2026-10-24; the rest of F1 landed 2026-11-06): the fs scope still reaches every non-hidden `$HOME/**/*.json|csv|md|yaml`, and since 2026-12-02 (`f040f94`) also reads and writes `*.html|htm|css|svg|xml|txt|base` and reads `*.xlsx|xlsm`, images and fonts anywhere under `$HOME`, so this grew rather than shrank; grant the data, Documents and vault folders and dialog-picked files at runtime instead (persisted across launches), with each write path (a document's `images/`) inside a grant. `opener:allow-open-path` stays unscoped; `openLocalPath` asks before a program or a shared document's link.

## Obsidian and TaskNotes (author 2026-09-07: the adoption bet; correct, great, useful)

The bundle `docs/v2.0/24-obsidian-vault.md` is promoted to the flagship track; its § Defaults are the
build rules and § Sequencing the order (A′ → A → B → D → C → F → I → J → E). Every item ships
verified in the desktop app against the demo vault. Landed ledger: the bundle's § What stands today.

- [ ] **The plugin lets a cell's web image load** (`networkAllowed()` is true there, a vault note never being foreign),
  where the site's Obsidian page (`ObsidianPage.tsx`) and `tree/specs/integrations/obsidian-plugin.md` say the plugin
  makes no network access. Say so there, or gate images as the app does.

## Platforms

### Desktop (low priority, author 2026-11-10)

- [ ] **A page's own `.js` and `.mjs` files can't be read on desktop** (static review 2026-12-10): `pageScripts()` accepts them and `HtmlPageNode.scripts()` reads them through `readFileText`, but `fs:allow-read-text-file` in `src-tauri/capabilities/default.json` lists no `$HOME/**/*.js` or `*.mjs`, so the read is refused outside tests and the bundled demo vault. Add both, read-only.
- [ ] **A page window's reload can show the previous payload** (static review 2026-12-10): `page_window::desktop::push()` evals the push before storing the payload in `Pages`; when the body or scripts change, `window.__solenoidPush` (`src/page/main.tsx`) reloads, and `on_page_load(Finished)` re-pushes whatever `Pages` holds. Store first, then eval.
- [ ] **`../` links from a nested page land a folder too deep** (static review 2026-12-10): the window loads at `solpage://localhost/page.html`, so the browser resolves `<a href="../b.html">` in `pages/sub/a.html` to `/b.html` before `on_navigation` sees it, and `followed()` looks up `pages/sub/b.html` instead of `pages/b.html`. Needs the window to load at the page's own path, or the link's raw href.
- [ ] **`linux_webview.rs` turns off `AsyncOverflowScrolling` by name**: a renamed identifier in a WebKitGTK update fails silently. Log when no identifier matched, and set `bundle.linux.deb.depends: ["libwebkit2gtk-4.1-0 (>= 2.42)"]`.
  *Ready: no line of the landing test holds, so an agent picks (the test is agent-made; its rank isn't listed) (`Chain: triage`, 2026-12-28).*
- [ ] **An AI app can't see the canvas or a Dashboard** (a Claude session's report, 2026-12-31): a `see_graph` tool that answers a picture of the open graph, one group, or a Dashboard's board. A web page can't take a true picture of itself, so it needs the webview's own (`CapturePreview` on Windows, `webkit_web_view_get_snapshot` on Linux) in `src-tauri/src/agent.rs`, an image in the launcher's answer (`scripts/launcher.ts` sends text alone), and the person's leave, since it shows whatever is on screen ([[mcp-server]]).
