---
aliases: ["Desktop updates"]
tags: [spec, platform]
---
<!-- [[B2]] webTryDesktopFull, [[C132]] workspaceTree -->

# Spec: Desktop updates

Serves [[B2]] webTryDesktopFull. The desktop app finds its own newer releases on GitHub and, on Windows, puts one in its place.

- **Files:** `src-tauri/src/update.rs` finds, downloads, checks and swaps; `updates.ts` asks it and says what came of it; `Settings.tsx` (`UpdatesSection`) and Help ▸ Check for updates are the ways in; `.github/workflows/desktop-build.yml` stamps each build.

## Tracks

- **Two tracks** (Settings ▸ Updates, `updateTrack`): Main takes full releases (`v1.7.0`). Preview takes whichever is newest, previews (`v1.7-preview.6`) included, so it moves to the full release when that comes out.
- **The first start picks the track** the build came from: a preview starts on Preview, a full release on Main.
- **Never backwards.** Versions order as they were released: `1.7-preview.2`, `1.7-preview.10`, `1.7` (the same as `1.7.0`), `1.7.1`. A preview switched to Main waits for the full release that follows it; it isn't offered the older one, whose reader could refuse a document saved since.
- A draft, a tag that isn't a version, and a release without this platform's file are passed over.

## What a build is

`desktop-build.yml` names the release before it builds and compiles the name in (`SOLENOID_RELEASE`): a tag's own version, a preview's next number, or on `main` the version its tag will publish. A build made anywhere else has no name; it says so in Settings and never updates itself, since it may be newer than any release. A preview's tag never reuses `main`'s build, which carries the full release's name.

## Finding one

- With **Check automatically** on (the default), the app asks GitHub for the list of releases at each start and every six hours. A release is named once in a notice; one passed over isn't offered again until the next, and Check for Updates always answers.
- The request carries nothing about the user or their documents. A failed automatic check says nothing.

## Putting it in place

- **Windows.** The app ships as one exe with no installer, which Tauri's own updater can't replace. Update downloads the exe, checks its size and SHA-256 against the ones GitHub lists for the release, writes it beside the running one, renames the running one to `.old` and takes its name. The file keeps the name the user gave it, so shortcuts, pins and Open with keep working. If the new one can't take its place the old one goes back.
- **Restart Now** captures the open document, writes every file, and restarts. Left alone, the new version starts with the next launch. The `.old` file is removed at the next start.
- **Linux.** A `.deb` is the package manager's to install, so the notice opens the release's page.
- **What is trusted:** GitHub over TLS, and the checksum in its release list. There is no signature of our own, so whoever can publish a release in the repository can update every app, as they can replace the file a person downloads. A signing key is the next step if the app gets users beyond its author.

Tests: `update.rs` covers version order, both tracks, drafts and missing files, the checksum and the swap. Under Wine, a running exe refused an overwrite and allowed the rename the swap depends on. `updates.test.ts` covers the notices and the track a first start picks.
