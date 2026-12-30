// [[C132]] workspaceTree, [[workspace-tree#Where the tree comes from]]
// On the desktop every document that isn't an example is a file under the Documents folder, and autosave writes
// through to it; a rename or move in the tree is one on disk, and a file changed outside the app comes back in.
import { documentStore } from "./documentStore";
import { graphFingerprint, pathUnder, samePath, textHash, type FileStamp } from "./documentStoreCore";
import { loadRefusal, type SavedGraph } from "./persistence";
import { validateSavedGraph } from "./persistenceCore";
import { isGraphRebuilding } from "./process";
import { settingsStore } from "./settingsStore";
import {
  isDesktop, isAndroidApp, ensureDir, pathExists, joinPath, dirOfPath, writeTextFilePath, readTextFilePath, documentsDir,
  fileTime, renamePath, moveFolderOnDisk, readBinaryFilePath, writeBinaryFilePath, isInsideVault,
} from "./fileBridge";
import { pushNotice, dismissNotice } from "./noticeStore";
import { requestChoice } from "./confirmStore";
import { withDefaults } from "./graphDefaults";
import { mergeGraphs } from "./graphMerge";
import { showOutsideChange } from "./outsideChange";
import { isAgentFile, tellAgentFolder } from "./agentFolder";

/** Desktop only: Android keeps documents in a folder the user granted, by its own rules. */
export const diskBacked = (): boolean => isDesktop() && !isAndroidApp();

const DELAY = 800;
/** How often the open document's file is looked at while the window shows. */
const WATCH_EVERY = 750;

/** What each document's file holds, as last written or read: where a change on both sides started from. */
const inFile = new Map<string, SavedGraph>();

type FileDoc = ReturnType<typeof documentStore.fileWork>[number];
const docOf = (id: string): FileDoc | undefined => documentStore.fileWork().find((d) => d.id === id);
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

let _tail: Promise<unknown> = Promise.resolve();
/** Runs one at a time everything that writes, moves or reads back a document's file. Never call it inside itself. */
export function withFiles<T>(fn: () => Promise<T>): Promise<T> {
  const run = _tail.then(fn, fn);
  _tail = run.catch(() => undefined);
  return run;
}

/** The Documents folder setting, or `Documents/Solenoid` under the home folder, then kept as the setting. */
export async function docsRoot(): Promise<string> {
  const set = String(settingsStore.get("docsFolder") ?? "").trim();
  if (set) return set;
  const fallback = await joinPath(await documentsDir(), "Solenoid");
  settingsStore.set("docsFolder", fallback);
  return fallback;
}

/** The tree folder a file sits in, or undefined when it is outside the Documents folder. */
export async function folderOfFile(path: string): Promise<string | undefined> {
  const rel = await docsRoot().then((root) => pathUnder(root, path), () => null);
  return rel === null ? undefined : rel.split(/[\\/]/).slice(0, -1).join("/");
}

/** A name a file can carry on every system: no separators or reserved characters, no leading dot (the desktop's file
 *  scope refuses hidden names), no trailing dot or space (Windows drops them), no Windows device name, never empty. */
export function fileStem(name: string): string {
  const s = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/\.json$/i, "")
    .replace(/^[.\s]+/, "").replace(/[.\s]+$/, "");
  if (!s) return "Untitled";
  return /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i.test(s) ? `${s} doc` : s;
}

/** Paths handed out this session, so two documents named alike never pick the same free name in one pass. */
const claimed = new Set<string>();

/** A tree folder's place below the Documents folder: each name as a folder on disk can carry it. */
const diskFolder = (folder: string): string => folder.split("/").map((p) => p.trim()).filter(Boolean).map(fileStem).join("/");
const dirFor = async (folder: string): Promise<string> => joinPath(await docsRoot(), ...diskFolder(folder).split("/").filter(Boolean));

/** `<dir>/<name>.json`, numbered past a name already taken (`Untitled 2.json`); the folder is created. A document
 *  looking for a new name takes the one its file already has (`own`), a change of case alone included. */
async function freshPath(dir: string, name: string, own?: string): Promise<string> {
  await ensureDir(dir);
  const stem = fileStem(name);
  for (let k = 1; ; k++) {
    const path = await joinPath(dir, `${k === 1 ? stem : `${stem} ${k}`}.json`);
    if (own && (path === own || samePath(path, own))) return path;
    if (!claimed.has(path) && !(await pathExists(path))) {
      claimed.add(path);
      return path;
    }
  }
}

// ── Writing ──

const failed = new Set<string>();

/** Writes a document's graph to its file, giving it one first when it has none. False, with a notice, on a failure. */
async function writeDoc(d: FileDoc): Promise<boolean> {
  let fresh: string | undefined;
  try {
    if (!d.filePath) fresh = await freshPath(await dirFor(d.folder), d.name);
    const path = d.filePath ?? fresh!;
    const text = JSON.stringify({ ...d.graph, savedAt: Date.now() }, null, 2);
    await writeTextFilePath(path, text);
    if (fresh) documentStore.bindToPath(d.id, fresh);
    // Saved as of the copy written: an edit made while the pass awaited is newer and goes next pass.
    documentStore.markFileSaved(d.id, d.updatedAt, await stampOf(path, text, d.graph));
    inFile.set(d.id, d.graph);
    failed.delete(d.id);
    return true;
  } catch (e) {
    // A name claimed for a file that was never written is free again, so the retry takes it.
    if (fresh) claimed.delete(fresh);
    if (!failed.has(d.id)) pushNotice(`Couldn't write “${d.name}” to its file: ${reason(e)}`, "error", 0);
    failed.add(d.id);
    return false;
  }
}

export async function stampOf(path: string, text: string, graph: SavedGraph): Promise<FileStamp> {
  return { mtime: await fileTime(path), hash: textHash(text), print: graphFingerprint(graph) };
}

const isStale = (d: FileDoc): boolean => !d.filePath || d.updatedAt > (d.fileSavedAt ?? 0);

let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let again = false;

/** One pass: each kept document without a file gets one, and each whose library copy is newer than its file is
 *  written, unless the file changed outside the app. A document changed during its write goes next pass. */
export async function syncFiles(): Promise<void> {
  if (running) { again = true; return; }
  running = true;
  const conflicts: string[] = [];
  try {
    await withFiles(async () => {
      for (const { id } of documentStore.fileWork()) {
        const d = docOf(id);
        if (!d || !isStale(d) || held.has(id)) continue;
        const outside = await readOutside(d);
        if (outside) { if (await settle(d, outside)) conflicts.push(id); continue; }
        await writeDoc(d);
      }
    });
  } finally {
    running = false;
    if (again) { again = false; schedule(); }
  }
  for (const id of conflicts) void askWhose(id);
}

/** Writes what these documents still have to write, before they leave the library. The names that couldn't be. */
export async function flushToFiles(ids: string[]): Promise<string[]> {
  if (!diskBacked()) return [];
  return withFiles(async () => {
    const cur = documentStore.currentId();
    if (cur && ids.includes(cur)) documentStore.captureCurrent();
    const lost: string[] = [];
    for (const id of ids) {
      const d = docOf(id);
      if (!d || !isStale(d)) continue;
      if ((await readOutside(d)) || !(await writeDoc(d))) lost.push(d.name);
    }
    return lost;
  });
}

function schedule(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void syncFiles(); }, DELAY);
}

// ── A file changed outside the app ([[workspace-tree#A file changed outside the app]]) ──

interface Outside { stamp: FileStamp; graph: SavedGraph | null }

/** Documents whose file waits for an answer; nothing is written to it until then. */
const held = new Set<string>();
/** The notice up for a file that no longer reads as a graph, and the text it was about. */
const unreadable = new Map<string, { hash: string; notice: number }>();
function clearUnreadable(id: string): void {
  const u = unreadable.get(id);
  if (u) { dismissNotice(u.notice); unreadable.delete(id); }
}

/** What the file holds, when something other than this app wrote it since; null when it is as this app left it, is
 *  gone, or can't be looked at. */
async function readOutside(d: FileDoc): Promise<Outside | null> {
  if (!d.filePath) return null;
  const mtime = await fileTime(d.filePath);
  if (mtime === null) return null;
  if (mtime === d.fileStamp?.mtime) {
    if (!isStale(d)) inFile.set(d.id, d.graph);
    return null;
  }
  let text: string;
  try { text = await readTextFilePath(d.filePath); } catch { return null; }
  const hash = textHash(text);
  let graph: SavedGraph | null = null;
  try {
    const parsed = JSON.parse(text) as SavedGraph;
    if (validateSavedGraph(parsed).ok && !loadRefusal(parsed)) graph = parsed;
  } catch { /* half written by the other app, or not a graph */ }
  const stamp: FileStamp = { mtime, hash, print: graph ? graphFingerprint(graph) : "" };
  // Touched but not changed, a file from before stamps were kept, or the very graph this document holds.
  const same = d.fileStamp ? hash === d.fileStamp.hash : mtime <= (d.fileSavedAt ?? 0) + 60_000;
  if (same || (graph && stamp.print === graphFingerprint(d.graph))) {
    documentStore.markFileSaved(d.id, same ? d.fileSavedAt : d.updatedAt, same && d.fileStamp ? { ...d.fileStamp, mtime } : stamp);
    clearUnreadable(d.id);
    return null;
  }
  return { stamp, graph };
}

/** Takes the file's version when there are no edits here to lose. True when there are, so the user has to say. */
async function settle(d: FileDoc, out: Outside): Promise<boolean> {
  if (!out.graph) {
    // A file caught mid-write reads whole on the next look, so only one that stays unreadable is told.
    const seen = unreadable.get(d.id);
    if (seen?.hash === out.stamp.hash) {
      if (seen.notice < 0) {
        seen.notice = pushNotice(`The file for “${d.name}” was changed outside Solenoid and isn't a Solenoid graph now, so nothing is being saved to it.`, "error", 0,
          { label: "Overwrite", onClick: () => { clearUnreadable(d.id); void keepMine(d.id, out.stamp); } });
      }
    } else {
      clearUnreadable(d.id);
      unreadable.set(d.id, { hash: out.stamp.hash, notice: -1 });
    }
    return false;
  }
  clearUnreadable(d.id);
  const open = d.id === documentStore.currentId();
  // Nothing awaits between this capture and the take, so an edit made while the file was read is in it. A field being
  // typed in stays open: the take leaves the cards it doesn't change alone.
  if (open && !documentStore.captureCurrent({ keepDrafts: true })) return false;
  const mine = docOf(d.id) ?? d;
  const print = mine.fileStamp?.print;
  const edited = isStale(mine) && (print === undefined || graphFingerprint(mine.graph) !== print);
  // Another program may leave a card's defaults out, which would read as a change to every one of its settings.
  const full = (g: SavedGraph) => withDefaults(g, mine.graph);
  let graph = full(out.graph);
  let kept = 0;
  if (edited) {
    const base = inFile.get(d.id);
    const merged = base && mergeGraphs(full(base), mine.graph, graph);
    // In its own folder the AI app gives way; anywhere else the other side may be the person too, so they are asked.
    if (!merged || (merged.clash.length && !isAgentFile(d.filePath))) { held.add(d.id); return true; }
    graph = merged.graph;
    kept = merged.clash.length;
  }
  const took = await documentStore.takeFile(d.id, graph, out.stamp);
  if (!took) return false;
  inFile.set(d.id, out.graph);
  // The file lacks what was edited here, so it is written again.
  if (edited) { documentStore.markFileSaved(d.id, 0, out.stamp); schedule(); }
  if (open && took === "step") showOutsideChange(d.name, mine.graph, graph, kept > 0);
  else if (open) pushNotice(`Reloaded “${d.name}”: its file changed outside Solenoid.`, "info");
  return false;
}

/** The document's version goes over the one outside: that one is now known, so the next pass writes. */
async function keepMine(id: string, stamp: FileStamp): Promise<void> {
  documentStore.markFileSaved(id, 0, stamp);
  schedule();
}

async function askWhose(id: string): Promise<void> {
  const name = docOf(id)?.name;
  try {
    if (name === undefined) return;
    const choice = await requestChoice({
      message: `The file for “${name}” changed outside Solenoid, and you've edited it here too. Which version should it have?`,
      confirmLabel: "Use the File",
      altLabel: "Keep Both",
      cancelLabel: "Keep Mine",
      dismissAs: "alt",
    });
    await withFiles(async () => {
      if (id === documentStore.currentId()) documentStore.captureCurrent();
      const d = docOf(id);
      const out = d && (await readOutside(d));
      if (!d || !out?.graph) return;
      if (choice === "cancel") { await keepMine(id, out.stamp); return; }
      if (choice === "alt") {
        const copy = documentStore.keepCopy(id);
        if (copy) pushNotice(`Your edits are in “${copy}”.`, "info");
      }
      if (await documentStore.takeFile(id, out.graph, out.stamp)) inFile.set(id, out.graph);
    });
  } finally {
    held.delete(id);
    schedule();
  }
}

/** Looks at these documents' files and takes in any that changed outside the app; an example has none. */
export async function checkFiles(ids: string[]): Promise<void> {
  if (!diskBacked() || isGraphRebuilding()) return;
  const conflicts: string[] = [];
  await withFiles(async () => {
    for (const id of ids) {
      let d = docOf(id);
      if (!d?.filePath || held.has(id)) continue;
      if (!(await readOutside(d))) continue;
      // Edits on the canvas since the last autosave count.
      if (id === documentStore.currentId() && !documentStore.captureCurrent({ keepDrafts: true })) continue;
      d = docOf(id);
      const out = d && (await readOutside(d));
      if (d && out && (await settle(d, out))) conflicts.push(id);
    }
  });
  for (const id of conflicts) void askWhose(id);
}

// ── A rename or move in the tree, on disk first ([[D103]] folderOnDisk) ──

/** Moves a document's file into `dir` as `name`, its images beside it. False, with a notice, when the disk refuses. */
async function refile(d: FileDoc, dir: string, name: string): Promise<boolean> {
  const from = d.filePath!;
  let to: string | undefined;
  try {
    to = await freshPath(dir, name, from);
    if (to === from) return true;
    if (await pathExists(from)) {
      const fromDir = await dirOfPath(from);
      if (!samePath(fromDir, dir)) await copyImages(d.graph, fromDir, dir);
      await renamePath(from, to);
      documentStore.bindToPath(d.id, to);
    } else {
      // Its file was deleted outside the app: the next pass writes it anew at the new place.
      documentStore.bindToPath(d.id, to);
      documentStore.markFileSaved(d.id, 0);
    }
    claimed.delete(from);
    return true;
  } catch (e) {
    if (to) claimed.delete(to);
    pushNotice(`Couldn't move the file for “${d.name}”: ${reason(e)}`, "error", 0);
    return false;
  }
}

/** A graph names its images by their place beside its file, so they go along; the originals stay for any other
 *  document that shows them. */
async function copyImages(graph: SavedGraph, fromDir: string, toDir: string): Promise<void> {
  const names = new Set([...JSON.stringify(graph).matchAll(/"assetPath":("(?:[^"\\]|\\.)+")/g)].map((m) => JSON.parse(m[1]) as string));
  for (const rel of names) {
    if (!isInsideVault(rel)) continue;
    const from = await joinPath(fromDir, ...rel.split("/")), to = await joinPath(toDir, ...rel.split("/"));
    if (!(await pathExists(from))) continue;
    const bytes = await readBinaryFilePath(from);
    if (await pathExists(to)) {
      const there = await readBinaryFilePath(to);
      if (there.length === bytes.length && there.every((b, i) => b === bytes[i])) continue;
      throw new Error(`that folder already has a different image at ${rel}`);
    }
    await ensureDir(await dirOfPath(to));
    await writeBinaryFilePath(to, bytes);
  }
}

/** Renames a document, and its file when that is in the Documents folder. */
export async function renameDocument(id: string, name: string): Promise<void> {
  const v = name.trim();
  if (!v) return;
  if (!diskBacked()) { documentStore.rename(id, v); return; }
  await withFiles(async () => {
    const d = docOf(id);
    if (d?.filePath && d.name !== v && pathUnder(await docsRoot(), d.filePath) !== null
      && !(await refile(d, await dirOfPath(d.filePath), v))) return;
    documentStore.rename(id, v);
  });
}

/** Moves a document to a tree folder, and its file when that is in the Documents folder. */
export async function moveDocument(id: string, folder: string): Promise<void> {
  if (!diskBacked()) { documentStore.moveToFolder(id, folder); return; }
  await withFiles(async () => {
    const d = docOf(id);
    if (d?.filePath && d.folder !== folder && pathUnder(await docsRoot(), d.filePath) !== null
      && !(await refile(d, await dirFor(folder), d.name))) return;
    documentStore.moveToFolder(id, folder);
  });
}

/** A folder's new path, its folder on disk moved first; the old path when the disk refuses. */
async function moveOnDisk(from: string, to: string, commit: () => string): Promise<string> {
  if (!diskBacked() || to === from) return commit();
  return withFiles(async () => {
    const [a, b] = [diskFolder(from), diskFolder(to)];
    const [dirA, dirB] = [await dirFor(from), await dirFor(to)];
    if (a !== b && (await pathExists(dirA))) {
      try {
        await moveFolderOnDisk(await docsRoot(), a, b);
      } catch (e) {
        pushNotice(`Couldn't move the folder “${from.slice(from.lastIndexOf("/") + 1)}”: ${reason(e)}`, "error", 0);
        return from;
      }
      documentStore.rebaseFiles(dirA, dirB);
    }
    return commit();
  });
}

export const renameFolder = (path: string, name: string): Promise<string> =>
  moveOnDisk(path, documentStore.folderRenamed(path, name), () => documentStore.renameFolder(path, name));
export const moveFolder = (path: string, parent: string): Promise<string> =>
  moveOnDisk(path, documentStore.folderMoved(path, parent), () => documentStore.moveFolder(path, parent));

// ── Starting ──

let started = false;

/** Starts keeping files after the library restores: every file is looked at (it may have changed while the app was
 *  closed) and caught up, then a pass runs after each burst of library changes, the open document's file is watched
 *  while the window shows, and every file is looked at again when the user comes back to it. */
export function startDesktopDocs(): void {
  if (started || !diskBacked()) return;
  started = true;
  const all = () => documentStore.fileWork().map((d) => d.id);
  const open = () => { const id = documentStore.currentId(); return id ? [id] : []; };
  let current = documentStore.currentId();
  documentStore.subscribe(() => {
    schedule();
    if (documentStore.currentId() !== current) { current = documentStore.currentId(); setTimeout(() => void checkFiles(open()), 0); }
  });
  void checkFiles(all()).then(schedule);
  window.addEventListener("focus", () => void checkFiles(all()));
  setInterval(() => {
    if (document.visibilityState === "visible") void checkFiles(open());
    void tellAgentFolder(docOf(documentStore.currentId() ?? "")?.filePath);
  }, WATCH_EVERY);
}
