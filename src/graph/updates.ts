// [[B2]] webTryDesktopFull; tree/specs/platform/desktop-updates.md
// Updating the desktop app from the app: the shell finds, downloads and swaps in a release (`src-tauri/src/update.rs`);
// this asks it on the user's track and says what came of it.
import { documentStore } from "./documentStore";
import { diskBacked, flushToFiles } from "./desktopDocs";
import { dismissNotice, pushNotice } from "./noticeStore";
import { settingsStore } from "./settingsStore";
import { openExternal } from "./fileBridge";
import { createNotifier, readSaved, writeSaved } from "./storeKit";

interface Found { version: string; page: string; installs: boolean }

const TOLD_KEY = "solenoid.updates.told";
const EVERY = 6 * 60 * 60 * 1000;
const DOWNLOADS = "https://github.com/bubba8587/solenoid/releases";

let _builtAs: string | null = null;
let _busy = false;
let _ready: string | null = null;
let _notice = 0;
const { notify, subscribe } = createNotifier();

const call = async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function say(...args: Parameters<typeof pushNotice>): void {
  dismissNotice(_notice);
  _notice = pushNotice(...args);
}

/** `builtAs` is null for a build made outside a release, which has nothing to compare and never updates itself. */
export const updates = {
  subscribe,
  builtAs: (): string | null => _builtAs,
  busy: (): boolean => _busy,
};

/** Looks for a newer release on the user's track. `quiet` is the app's own look: it speaks only for a release it
 *  hasn't named before, so a passed-over one isn't offered at every start. */
export async function checkForUpdates(quiet = false): Promise<void> {
  if (_busy) return;
  if (_ready) { if (!quiet) offerRestart(_ready); return; }
  if (!_builtAs) {
    if (!quiet) say("This build didn't come from a release, so it doesn't update itself.", "info", undefined, { label: "Releases", onClick: () => void openExternal(DOWNLOADS) });
    return;
  }
  _busy = true;
  notify();
  try {
    const previews = settingsStore.get("updateTrack") === "preview";
    const found = await call<Found | null>("update_check", { previews });
    if (!found) {
      if (!quiet) say(`Solenoid ${_builtAs} is the newest ${previews ? "release or preview" : "release"}.`);
      return;
    }
    if (quiet && readSaved(TOLD_KEY) === found.version) return;
    writeSaved(TOLD_KEY, found.version);
    say(`Solenoid ${found.version} is out. You have ${_builtAs}.`, "info", 0, found.installs
      ? { label: "Update", onClick: () => void install(found) }
      : { label: "Download", onClick: () => void openExternal(found.page) });
  } catch (e) {
    if (!quiet) say(`Couldn't check for updates: ${reason(e)}.`, "error");
  } finally {
    _busy = false;
    notify();
  }
}

async function install(found: Found): Promise<void> {
  if (_busy) return;
  _busy = true;
  notify();
  say(`Downloading Solenoid ${found.version}…`, "info", 0);
  try {
    await call("update_install", { version: found.version });
    _ready = found.version;
    offerRestart(found.version);
  } catch (e) {
    say(`Couldn't update: ${reason(e)}.`, "error", 0, { label: "Download", onClick: () => void openExternal(found.page) });
  } finally {
    _busy = false;
    notify();
  }
}

function offerRestart(version: string): void {
  say(`Solenoid ${version} is ready. It starts the next time you open the app.`, "info", 0, { label: "Restart Now", onClick: () => void restart() });
}

async function restart(): Promise<void> {
  if (!documentStore.captureCurrent()) { offerRestart(_ready!); return; }
  // One that can't be written keeps its edits in the library, and is written after the restart.
  await flushToFiles(documentStore.fileWork().map((d) => d.id));
  await call("update_restart");
}

let started = false;

/** Learns what this build is, puts an unset track on the kind it came from, and starts looking. */
export async function startUpdates(): Promise<void> {
  if (started || !diskBacked()) return;
  started = true;
  _builtAs = await call<string | null>("built_as").catch(() => null);
  if (!settingsStore.get("updateTrack")) settingsStore.set("updateTrack", _builtAs?.includes("-preview.") ? "preview" : "main");
  notify();
  if (!_builtAs) return;
  const look = () => { if (settingsStore.get("updateCheck")) void checkForUpdates(true); };
  setTimeout(look, 8000);
  setInterval(look, EVERY);
}
