// [[A1]] visualGraphCalculator, [[save-format#A save loses nothing quietly]]
// Disk save and open. The documentStore library stays the working store; a document bound to a path saves through to it.

import { flushDrafts } from "./draftFlush";
import { serializeGraph, type SavedGraph } from "./persistence";
import { validateSavedGraph } from "./persistenceCore";
import { documentStore } from "./documentStore";
import {
  isDesktop,
  saveTextFileDialog,
  writeTextFilePath,
  openTextFileDialog,
  fileNameFromPath,
  pickSaveGraphPath,
  readTextFilePath,
  dirOfPath,
  joinPath,
  isAndroidApp,
} from "./fileBridge";
import { diskFiles } from "./diskFiles";
import { checkFiles, diskBacked, docsRoot, fileStem, folderOfFile, stampOf, withFiles } from "./desktopDocs";
import { isGraphRebuilding } from "./process";
import { bundleLocalImages } from "./imageAssets";
import { pushNotice } from "./noticeStore";
import { requestConfirm } from "./confirmStore";
import { requestTreeRename } from "./treeRename";
import { documentOnFile, isDataFile } from "./openData";
import { allowPickedFile } from "./pickedFiles";

function suggestedName(): string {
  const n = documentStore.currentName().trim() || "Untitled";
  return /\.json$/i.test(n) ? n : `${n}.json`;
}

/** What the Save dialog starts on: beside the document's own file, else the Documents folder. The bare name where the
 *  platform has its own picker or won't name a folder. */
async function suggestedPath(): Promise<string> {
  if (!diskBacked()) return suggestedName();
  try {
    const own = documentStore.currentFilePath();
    return await joinPath(own ? await dirOfPath(own) : await docsRoot(), `${fileStem(suggestedName())}.json`);
  } catch { return suggestedName(); }
}

/** Save (Ctrl+S): autosave done now. An example not yet kept is saved to the file tree on a yes; a document bound to a
 *  file on desktop also writes through to it. Save As (`saveToDisk({ forceDialog: true })`) is the export. */
export async function saveNow(): Promise<void> {
  const docId = documentStore.currentId();
  if (!docId) return;
  if (documentStore.currentIsExample()) {
    const name = documentStore.currentName();
    const ok = await requestConfirm({
      message: `Save “${name}” to your documents? It's an example, so it isn't in your file tree until you save it.`,
      confirmLabel: "Save",
    });
    if (!ok || documentStore.currentId() !== docId) return;
    // captureCurrent flushes open drafts first.
    documentStore.captureCurrent();
    documentStore.keepCurrent();
    pushNotice(`Saved “${name}” to your documents`, "info", 2500);
    requestTreeRename(docId);
    return;
  }
  if (isDesktop() && documentStore.currentFilePath()) return saveToDisk();
  documentStore.captureCurrent();
  pushNotice("Saved", "info", 1500);
}

// A save belongs to the document current when it began; a switch during one of its awaits abandons it rather than writing the other document.
export async function saveToDisk(opts: { forceDialog?: boolean } = {}): Promise<void> {
  const docId = documentStore.currentId();
  if (!docId) return;
  const stillCurrent = (): boolean => {
    if (documentStore.currentId() === docId) return true;
    pushNotice("You switched documents before the save finished, so nothing was saved.", "warn");
    return false;
  };
  documentStore.captureCurrent();
  try {
    if (isDesktop() && !opts.forceDialog && documentStore.currentFilePath()) {
      await checkFiles([docId]);
      if (!stillCurrent()) return;
    }
    if (isDesktop()) {
      // Resolve the destination first: bundling images stamps assetPaths that the JSON serialized afterwards must carry.
      let path = documentStore.currentFilePath();
      let fresh = false;
      if (!path || opts.forceDialog) {
        path = await pickSaveGraphPath(await suggestedPath());
        if (!path) return;
        if (!stillCurrent()) return;
        const holder = documentStore.documentAt(path);
        if (holder && holder.id !== docId) {
          pushNotice(`That file belongs to “${holder.name}”. Save under another name.`, "warn");
          return;
        }
        fresh = true;
      }
      const saved = await withFiles(async () => {
        // A rename may have moved the file while this waited.
        const target = fresh ? path! : documentStore.currentFilePath() ?? path!;
        flushDrafts();
        const { failed } = await bundleLocalImages(target);
        if (!stillCurrent()) return null;
        // The localStorage copy carries the stamped assetPaths too; captured before the file's instant, so the edit clock never reads later than the save.
        documentStore.captureCurrent();
        const g = serializeGraph();
        if (!g) return null;
        // One instant for the file bytes and the library clock, so a round trip through another machine reads the same stamp.
        const at = Date.now();
        g.savedAt = at;
        const text = JSON.stringify(g, null, 2);
        await writeTextFilePath(target, text);
        if (fresh) {
          documentStore.bindToPath(docId, target, fileNameFromPath(target));
          const folder = diskBacked() ? await folderOfFile(target) : undefined;
          if (folder !== undefined) documentStore.moveToFolder(docId, folder);
        }
        documentStore.markFileSaved(docId, at, await stampOf(target, text, g));
        return { target, failed };
      });
      if (!saved) return;
      const { failed } = saved;
      pushNotice(`Saved ${fileNameFromPath(saved.target)}`, "info", 2500);
      if (failed > 0) {
        pushNotice(`${failed} image${failed === 1 ? "" : "s"} couldn't be written to the images folder.`, "warn");
      }
      return;
    }
    flushDrafts();
    const g = serializeGraph();
    if (!g) return;
    const at = Date.now();
    g.savedAt = at;
    await saveTextFileDialog(suggestedName(), JSON.stringify(g, null, 2));
    documentStore.markFileSaved(docId, at);
  } catch (e) {
    console.error("[solenoid] save failed", e);
    pushNotice("Couldn't save the file.", "error", 0);
  }
}

export async function openFromDisk(startIn?: string): Promise<void> {
  let res: { path: string | null; content: string } | null;
  try {
    res = await openTextFileDialog(startIn ?? (diskBacked() ? await docsRoot().catch(() => undefined) : undefined));
  } catch (e) {
    console.error("[solenoid] open failed", e);
    pushNotice("Couldn't open the file picker.", "error", 0);
    return;
  }
  if (res) await openGraphText(res.content, res.path);
}

/** Opens a file by its path: one handed to the app by the system's Open with. A table opens as a new document. */
export async function openFilePathAsDocument(path: string): Promise<void> {
  // A document can't take the canvas while another is loading onto it, as at a launch.
  while (isGraphRebuilding()) await new Promise((r) => setTimeout(r, 50));
  if (isDataFile(path)) return openTable(path);
  let text: string;
  try {
    text = await readTextFilePath(path);
  } catch (e) {
    console.error("[solenoid] open failed", e);
    pushNotice(`Couldn't read ${fileNameFromPath(path)}.`, "error", 0);
    return;
  }
  await openGraphText(text, path);
}

async function openTable(path: string): Promise<void> {
  allowPickedFile(path);
  await documentStore.newFromGraph(documentOnFile(path), fileNameFromPath(path).replace(/\.[^.]+$/, ""));
}

/** Takes the files the system's Open with handed the app, those named at its launch and those sent while it runs. */
export async function startOpenedFiles(): Promise<void> {
  if (!diskBacked()) return;
  const [{ invoke }, { listen }] = await Promise.all([import("@tauri-apps/api/core"), import("@tauri-apps/api/event")]);
  let tail: Promise<void> = Promise.resolve();
  const take = () => {
    tail = tail.then(async () => {
      for (const path of await invoke<string[]>("take_opened_files")) await openFilePathAsDocument(path);
    }).catch((e) => console.error("[solenoid] opening a file failed", e));
    return tail;
  };
  await listen("solenoid://opened-files", () => void take());
  await take();
}

async function openGraphText(text: string, path: string | null): Promise<void> {
  let graph: SavedGraph;
  try {
    graph = JSON.parse(text) as SavedGraph;
  } catch {
    pushNotice("That file isn't valid JSON, so it can't be opened as a Solenoid graph.", "error", 0);
    return;
  }
  if (!validateSavedGraph(graph).ok) {
    pushNotice("That file isn't a valid Solenoid graph.", "error", 0);
    return;
  }
  if (!path) { await documentStore.importAsDocument(graph, "Imported"); return; }
  diskFiles.unhide(path);
  const folder = diskBacked() ? await folderOfFile(path) : undefined;
  await documentStore.importAsDocument(graph, fileNameFromPath(path), path, folder, isAndroidApp() ? undefined : await stampOf(path, text, graph));
  // A document that already had this file opened as it was here; the file may be newer.
  const id = documentStore.currentId();
  if (id) await checkFiles([id]);
}
