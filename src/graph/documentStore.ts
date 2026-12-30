// Mechanics: tree/specs/documents/per-doc-autosave-persistence.md.
import { flushDrafts } from "./draftFlush";
import { createNotifier } from "./storeKit";
import { serializeGraph, loadGraph, loadRefusal, type SavedGraph } from "./persistence";
import { isGraphRebuilding } from "./process";
import { takeAsStep } from "./canvasCommands";
import { withTrustOf } from "./outsideTrust";
import { loadRevealStore } from "./loadReveal";
import { chooseWriteSlot, chooseReadSlot, CURRENT_SAVE_VERSION } from "./persistenceCore";
import { pushNotice, dismissNotice } from "./noticeStore";
import { requestChoice } from "./confirmStore";
import { lastUserInput } from "./userInput";
import { saveTimeStore } from "./saveTimeStore";
import { SEEDS, DEFAULT_SEED_ID, type SeedId } from "./seeds";
import {
  emptyLibrary,
  getCurrent,
  uniqueName,
  addDocument,
  renameDocument,
  setCurrent,
  setDocPath,
  setDocFileSaved,
  setDocFromFile, editDocGraph,
  rebaseFilePaths,
  samePath,
  updateCurrentGraph,
  adoptLoadedGraph,
  removeDocument,
  duplicateDocument,
  validateLibrary,
  validateDoc,
  addFolder,
  allFolders,
  documentsIn,
  moveDocument,
  moveFolder,
  removeFolder,
  renameFolder,
  normalizeFolder,
  keepDocument,
  seedEdited,
  graphFingerprint,
  type DocLibrary,
  type FileStamp,
  type SolDoc,
} from "./documentStoreCore";

const INDEX_SLOT_A = "solenoid.docs.index.a";
const INDEX_SLOT_B = "solenoid.docs.index.b";
const docSlotKey = (id: string, slot: "a" | "b") => `solenoid.docs.doc.${id}.${slot}`;

const EMPTY_GRAPH: SavedGraph = { v: CURRENT_SAVE_VERSION, nodes: [], connections: [] };

interface IndexMeta { id: string; name: string; updatedAt: number; filePath?: string; folder?: string }
interface IndexSlot { seq: number; currentId: string | null; docs: IndexMeta[]; folders?: string[] }
interface DocSlot { seq: number; doc: SolDoc }

const { notify, subscribe, version } = createNotifier();
let _lib: DocLibrary = emptyLibrary();

function mirrorToDevServer(g: SavedGraph): void {
  if (!import.meta.env.DEV || typeof window === "undefined" || typeof fetch !== "function") return;
  if (typeof navigator !== "undefined" && navigator.webdriver) return;
  void fetch("/__dev-graph", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(g) })
    .catch(() => { /* no dev server behind this origin (tauri dev without vite, a preview) */ });
}
let _saveFailNoticeId: number | null = null;
let _captureFailNoticeId: number | null = null;
/** Counts the captures that serialized the canvas afresh (a save, a swap), so a capture taken before one is stale. */
let _freshCaptures = 0;
const _lastPersisted = new Map<string, SolDoc>();
let _seq = Date.now();
const nextSeq = () => ++_seq;

function newId(): string {
  return (typeof crypto !== "undefined" && crypto.randomUUID)
    ? crypto.randomUUID()
    : `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}


/** Each slot's seq as this tab last read or wrote it, so a save doesn't read both multi-MB slots back; another tab's write drops it. */
const slotSeqs = new Map<string, number | null>();
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => { if (e.key === null) slotSeqs.clear(); else slotSeqs.delete(e.key); });
}

function readSlotSeq(key: string): number | null {
  const known = slotSeqs.get(key);
  if (known !== undefined) return known;
  let seq: number | null = null;
  try {
    const raw = localStorage.getItem(key);
    const m = raw ? /^\{"seq":(\d+)/.exec(raw) : null;
    seq = m ? Number(m[1]) : null;
  } catch {
    return null;
  }
  slotSeqs.set(key, seq);
  return seq;
}

function readParsed<T>(key: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Partial<T>) : null;
  } catch {
    return null;
  }
}

function writeToOlderSlot(keyA: string, keyB: string, value: unknown): boolean {
  const slot = chooseWriteSlot(readSlotSeq(keyA), readSlotSeq(keyB));
  try {
    const key = slot === "a" ? keyA : keyB;
    const json = JSON.stringify(value);
    slotSeqs.delete(key);
    localStorage.setItem(key, json);
    const m = /^\{"seq":(\d+)/.exec(json);
    slotSeqs.set(key, m ? Number(m[1]) : null);
    return true;
  } catch {
    return false;
  }
}

function readNewestSlot<T, R>(keyA: string, keyB: string, validate: (o: Partial<T>) => R | null): R | null {
  const order = chooseReadSlot(readSlotSeq(keyA), readSlotSeq(keyB)) === "b" ? [keyB, keyA] : [keyA, keyB];
  for (const key of order) {
    const o = readParsed<T>(key);
    if (!o) continue;
    const v = validate(o);
    if (v) return v;
  }
  return null;
}

function removeDocSlots(id: string): void {
  try {
    localStorage.removeItem(docSlotKey(id, "a"));
    localStorage.removeItem(docSlotKey(id, "b"));
    slotSeqs.delete(docSlotKey(id, "a"));
    slotSeqs.delete(docSlotKey(id, "b"));
  } catch { /* storage disabled — nothing to remove */ }
}

function persist(): void {
  let ok = true;

  const index: IndexSlot = {
    seq: nextSeq(),
    currentId: _lib.currentId,
    docs: _lib.documents.map((d) => ({
      id: d.id,
      name: d.name,
      updatedAt: d.updatedAt,
      ...(d.filePath ? { filePath: d.filePath } : {}),
      ...(d.folder ? { folder: d.folder } : {}),
    })),
    ...(_lib.folders?.length ? { folders: _lib.folders } : {}),
  };
  if (!writeToOlderSlot(INDEX_SLOT_A, INDEX_SLOT_B, index)) ok = false;

  const liveIds = new Set<string>();
  for (const d of _lib.documents) {
    liveIds.add(d.id);
    if (_lastPersisted.get(d.id) === d) continue;
    const slot: DocSlot = { seq: nextSeq(), doc: d };
    if (writeToOlderSlot(docSlotKey(d.id, "a"), docSlotKey(d.id, "b"), slot)) {
      _lastPersisted.set(d.id, d);
    } else {
      ok = false;
    }
  }
  for (const id of [..._lastPersisted.keys()]) {
    if (!liveIds.has(id)) {
      removeDocSlots(id);
      _lastPersisted.delete(id);
    }
  }

  if (ok) {
    if (_saveFailNoticeId !== null) { dismissNotice(_saveFailNoticeId); _saveFailNoticeId = null; }
  } else if (_saveFailNoticeId === null) {
    _saveFailNoticeId = pushNotice(
      "Couldn't autosave: local storage may be full or disabled. Save your graph to a file (Ctrl+S) to be safe.",
      "error",
      0,
    );
  }
}

function readLibraryFromStorage(): DocLibrary | null {
  const index = readNewestSlot<IndexSlot, IndexSlot>(INDEX_SLOT_A, INDEX_SLOT_B, (o) => {
    if (!Array.isArray(o.docs)) return null;
    return {
      seq: typeof o.seq === "number" ? o.seq : 0,
      currentId: typeof o.currentId === "string" ? o.currentId : null,
      docs: o.docs as IndexMeta[],
      folders: Array.isArray(o.folders) ? (o.folders as string[]) : [],
    };
  });
  if (!index) return null;

  const documents: SolDoc[] = [];
  for (const meta of index.docs) {
    if (typeof meta?.id !== "string") continue;
    const doc = readNewestSlot<DocSlot, SolDoc>(docSlotKey(meta.id, "a"), docSlotKey(meta.id, "b"), (o) => (o.doc ? validateDoc(o.doc) : null));
    if (!doc) continue;
    // The folder comes from the index, which one write keeps whole, so a folder move cut off partway reads back on one side.
    const folder = normalizeFolder(typeof meta.folder === "string" ? meta.folder : "");
    if ((doc.folder ?? "") === folder) documents.push(doc);
    else {
      const { folder: _slot, ...rest } = doc;
      documents.push(folder ? { ...rest, folder } : rest);
    }
  }
  if (documents.length === 0) return null;
  const currentId = documents.some((d) => d.id === index.currentId) ? index.currentId : documents[0].id;
  const lib = validateLibrary({ documents, currentId, folders: index.folders });
  if (lib) {
    _lastPersisted.clear();
    for (const d of lib.documents) _lastPersisted.set(d.id, d);
  }
  return lib;
}


function makeDoc(name: string, graph: SavedGraph, folder?: string): SolDoc {
  return { id: newId(), name: uniqueName(_lib, name), graph, updatedAt: Date.now(), ...(folder ? { folder } : {}) };
}

/** Before a verb puts another document on screen: an example left as it opened goes (`drop`, once the switch is
 *  made); one the user changed asks first, Keep making it a document, Discard dropping it, Cancel staying. */
async function leaveExample(): Promise<{ go: boolean; drop?: string }> {
  const cur = getCurrent(_lib);
  if (!cur?.seed) return { go: true };
  if (!seedEdited(cur)) return { go: true, drop: cur.id };
  const choice = await requestChoice({
    message: `Discard changes to “${cur.name}”? It's an example, so your changes aren't saved unless you keep it as a document.`,
    confirmLabel: "Keep",
    altLabel: "Discard",
    cancelLabel: "Cancel",
  });
  if (choice === "cancel") return { go: false };
  if (choice === "confirm") {
    _lib = keepDocument(_lib, cur.id);
    persist();
    notify();
    return { go: true };
  }
  return { go: true, drop: cur.id };
}

/** The example left behind, gone once another document is current. */
function dropExample(id: string | undefined): void {
  if (!id || id === _lib.currentId || !_lib.documents.some((d) => d.id === id)) return;
  _lib = removeDocument(_lib, id);
  persist();
  notify();
}

/** When the document on the canvas loaded; until the user acts after it, what the canvas changes is its own settling. */
let _loadedAt: number | null = null;
const settling = (): boolean => _loadedAt !== null && lastUserInput() < _loadedAt;

/** The document as it reads in from a file: not the user's own words, so it asks before it fetches or runs a script. */
const asForeign = (graph: SavedGraph): SavedGraph => ({ ...graph, meta: { ...graph.meta, foreign: true, networkAllowed: undefined, scriptsAllowed: undefined } });

/** Loads the current document and adopts the loaded form, so a load's normalizing never reads as an edit. */
async function loadCurrent(graph: SavedGraph): Promise<boolean> {
  return (await loadGraph(graph)) && adoptLoaded();
}

function adoptLoaded(): true {
  if (typeof window !== "undefined") _loadedAt = performance.now();
  let loaded: SavedGraph | null = null;
  try { loaded = serializeGraph(); } catch { /* the next autosave reports it */ }
  if (loaded) { _lib = adoptLoadedGraph(_lib, loaded); persist(); }
  return true;
}

async function showCurrent(): Promise<boolean> {
  const cur = getCurrent(_lib);
  if (!cur) return false;
  return loadCurrent(cur.graph);
}

async function showCurrentSafe(revertTo?: string | null): Promise<void> {
  if (await showCurrent()) return;
  if (revertTo && _lib.documents.some((d) => d.id === revertTo)) {
    _lib = setCurrent(_lib, revertTo);
    persist();
    notify();
    return;
  }
  _lib = addDocument(_lib, makeDoc("Untitled", { ...EMPTY_GRAPH }));
  persist();
  notify();
  await loadGraph({ ...EMPTY_GRAPH });
}

/** `unsaved`: bound to a file and edited since its last file save. */
export interface DocMeta { id: string; name: string; updatedAt: number; current: boolean; folder: string; unsaved: boolean; filePath?: string }

export const documentStore = {
  subscribe,
  version,

  /** The file tree's documents: every one but an example not yet kept. */
  list(): DocMeta[] {
    return _lib.documents.filter((d) => !d.seed).map((d) => ({
      id: d.id,
      name: d.name,
      updatedAt: d.updatedAt,
      current: d.id === _lib.currentId,
      folder: d.folder ?? "",
      unsaved: !!d.filePath && d.updatedAt > (d.fileSavedAt ?? 0),
      filePath: d.filePath,
    }));
  },

  /** Each document's name, folder and last captured graph, for the Navigator's Everywhere search; read, never kept. */
  searchable: () => _lib.documents.filter((d) => !d.seed).map((d) => ({ id: d.id, name: d.name, folder: d.folder ?? "", graph: d.graph })),

  /** Each kept document's file state, for the desktop's one-file-per-document rule (`desktopDocs.ts`). */
  fileWork: () => _lib.documents.filter((d) => !d.seed).map((d) => ({
    id: d.id, name: d.name, folder: d.folder ?? "", graph: d.graph,
    filePath: d.filePath, updatedAt: d.updatedAt, fileSavedAt: d.fileSavedAt, fileStamp: d.fileStamp,
  })),

  /** Every folder path, sorted; a document's folder and its ancestors included. */
  folders: (): string[] => allFolders(_lib),
  documentsIn: (path: string): string[] => documentsIn(_lib, path).map((d) => d.id),
  /** The path a folder would have once renamed or moved; the library stays as it is. */
  folderRenamed: (path: string, name: string): string => renameFolder(_lib, path, name).path,
  folderMoved: (path: string, parent: string): string => moveFolder(_lib, path, parent).path,
  /** The document a file belongs to, by its path. */
  documentAt: (filePath: string): { id: string; name: string } | undefined => _lib.documents.find((d) => d.filePath && samePath(d.filePath, filePath)),

  newFolder(parent: string, name = "New folder"): string {
    const r = addFolder(_lib, parent, name);
    _lib = r.lib;
    persist();
    notify();
    return r.path;
  },

  renameFolder(path: string, name: string): string {
    const r = renameFolder(_lib, path, name);
    if (r.lib === _lib) return r.path;
    _lib = r.lib;
    persist();
    notify();
    return r.path;
  },

  moveFolder(path: string, parent: string): string {
    const r = moveFolder(_lib, path, parent);
    if (r.lib === _lib) return r.path;
    _lib = r.lib;
    persist();
    notify();
    return r.path;
  },

  moveToFolder(id: string, folder: string): void {
    const next = moveDocument(_lib, id, folder);
    if (next === _lib) return;
    _lib = next;
    persist();
    notify();
  },

  /** Takes the folder and every document under it out of the library; the open one among them hands the screen to another document. */
  async removeFolder(path: string): Promise<void> {
    if (isGraphRebuilding()) return;
    const wasCurrent = documentsIn(_lib, path).some((d) => d.id === _lib.currentId);
    _lib = removeFolder(_lib, path);
    if (_lib.documents.length === 0) {
      _lib = addDocument(_lib, makeDoc("Untitled", { ...EMPTY_GRAPH }));
      persist();
      notify();
      await loadGraph({ ...EMPTY_GRAPH });
      return;
    }
    persist();
    notify();
    if (wasCurrent) await showCurrentSafe();
  },

  currentId: (): string | null => _lib.currentId,
  currentName: (): string => getCurrent(_lib)?.name ?? "Untitled",
  currentFilePath: (): string | null => getCurrent(_lib)?.filePath ?? null,

  /** Is the open document an example not yet kept? */
  currentIsExample: (): boolean => !!getCurrent(_lib)?.seed,
  /** Has the open example been changed since it opened? */
  currentExampleEdited: (): boolean => { const cur = getCurrent(_lib); return !!cur && seedEdited(cur); },

  /** Keeps the open example as a document. */
  keepCurrent(): void {
    if (!_lib.currentId) return;
    _lib = keepDocument(_lib, _lib.currentId);
    persist();
    notify();
  },

  bindToPath(id: string, filePath: string, name?: string): void {
    // A file save is a keep: the example becomes a document.
    _lib = setDocPath(keepDocument(_lib, id), id, filePath, name);
    persist();
    notify();
  },

  /** After a folder of files moved on disk. */
  rebaseFiles(from: string, to: string): void {
    _lib = rebaseFilePaths(_lib, from, to);
    persist();
    notify();
  },

  markFileSaved(id: string, at: number = Date.now(), stamp?: FileStamp): void {
    _lib = setDocFileSaved(_lib, id, at, stamp);
    persist();
    notify();
  },

  /** Puts what a document's file holds now in its place, on the canvas too when it is open: there as a "step" undo takes
   *  back, or loaded whole. False while a load runs; the caller decides beforehand what becomes of the edits here. */
  async takeFile(id: string, graph: SavedGraph, stamp: FileStamp): Promise<"step" | "whole" | false> {
    if (isGraphRebuilding() || loadRefusal(graph)) return false;
    const mine = _lib.documents.find((d) => d.id === id)?.graph;
    const theirs = mine ? withTrustOf(mine, graph) : asForeign(graph);
    const at = typeof graph.savedAt === "number" ? Math.min(graph.savedAt, Date.now()) : Date.now();
    _lib = setDocFromFile(_lib, id, theirs, stamp, at);
    persist();
    notify();
    if (id !== _lib.currentId) return "whole";
    const step = await takeAsStep(theirs);
    if (step === "edited") {
      // The file doesn't have what the person did meanwhile, so it is written again.
      _lib = editDocGraph(_lib, id, serializeGraph() ?? theirs, Date.now());
      persist();
      notify();
    } else if (step) adoptLoaded();
    else if (step === null) await loadCurrent(theirs);
    return step ? "step" : "whole";
  },

  /** Puts an AI app's edit into a document: on the canvas as one undo step when it is open. False when it couldn't be
   *  put there. The file is written as after any edit. */
  async takeEdit(id: string, graph: SavedGraph): Promise<boolean> {
    const doc = _lib.documents.find((d) => d.id === id);
    if (!doc || isGraphRebuilding() || loadRefusal(graph)) return false;
    let now = withTrustOf(doc.graph, graph);
    if (id === _lib.currentId) {
      const step = await takeAsStep(now);
      if (step === false || (step === null && !(await loadGraph(now)))) return false;
      now = serializeGraph() ?? now;
    }
    _lib = editDocGraph(_lib, id, now, Date.now());
    persist();
    notify();
    return true;
  },

  /** A new document beside the others, the canvas left as it is. Its scripts and network ask first. */
  addGraph(graph: SavedGraph, name: string, folder?: string, file?: { path: string; stamp: FileStamp }): { id: string; name: string } {
    // A name is taken within its folder only: an AI app, and a file, say which folder they mean.
    const beside = { ..._lib, documents: _lib.documents.filter((d) => (d.folder ?? "") === (folder ?? "")) };
    const doc = { ...makeDoc(name, asForeign(graph), folder), name: uniqueName(beside, name) };
    if (file) Object.assign(doc, { filePath: file.path, fileStamp: file.stamp, fileSavedAt: doc.updatedAt });
    _lib = { ..._lib, documents: [..._lib.documents, doc] };
    persist();
    notify();
    return { id: doc.id, name: doc.name };
  },

  graphOf: (id: string): SavedGraph | undefined => _lib.documents.find((d) => d.id === id)?.graph,

  /** Whether what is on screen is an example as it opened, which nothing is lost by leaving. */
  onUntouchedExample: (): boolean => { const cur = getCurrent(_lib); return !!cur?.seed && !seedEdited(cur); },

  /** A second document holding `id`'s graph as it is here, beside it in the tree and with no file yet. */
  keepCopy(id: string): string | null {
    const src = _lib.documents.find((d) => d.id === id);
    if (!src) return null;
    const name = uniqueName(_lib, `${src.name} (my edits)`);
    _lib = { ..._lib, documents: [..._lib.documents, { id: newId(), name, graph: src.graph, updatedAt: Date.now(), ...(src.folder ? { folder: src.folder } : {}) }] };
    persist();
    notify();
    return name;
  },

  async restore(): Promise<boolean> {
    const lib = readLibraryFromStorage();
    if (!lib || lib.documents.length === 0) return false;
    _lib = lib;
    // An example left open elsewhere stays only if it was changed, then as a document: work is never lost.
    for (const d of lib.documents) {
      if (!d.seed || d.id === _lib.currentId) continue;
      _lib = seedEdited(d) ? keepDocument(_lib, d.id) : removeDocument(_lib, d.id);
    }
    persist();
    notify();
    await showCurrentSafe();
    return getCurrent(_lib) !== null;
  },

  freshCaptures: (): number => _freshCaptures,

  /** False only when the live graph could not be serialized; a swap verb then stays on this document. Open drafts commit first, except for the idle autosave (`keepDrafts`), which must not commit a field the user is still typing in. `graph` is the live canvas already serialized (the history's capture, `offerCapture`). */
  captureCurrent(opts?: { keepDrafts?: boolean; graph?: SavedGraph }): boolean {
    if (!_lib.currentId) return true;
    if (isGraphRebuilding()) return true;
    if (!opts?.keepDrafts) flushDrafts();
    let g: SavedGraph | null;
    try {
      g = opts?.graph ?? serializeGraph();
      if (!opts?.graph) _freshCaptures++;
    } catch (e) {
      console.error("[solenoid] capture failed", e);
      if (_captureFailNoticeId === null) {
        _captureFailNoticeId = pushNotice("Couldn't autosave this document, so your recent changes aren't saved. It stays open until a save succeeds.", "error", 0);
      }
      return false;
    }
    if (_captureFailNoticeId !== null) { dismissNotice(_captureFailNoticeId); _captureFailNoticeId = null; }
    if (!g) return true;
    _lib = settling() ? adoptLoadedGraph(_lib, g) : updateCurrentGraph(_lib, g, Date.now());
    persist();
    notify();
    mirrorToDevServer(g);
    return true;
  },

  async reloadCurrent(): Promise<void> {
    if (loadRevealStore.isActive()) return;
    if (!this.captureCurrent()) return;
    await showCurrent();
  },

  async newBlank(folder?: string): Promise<void> {
    if (isGraphRebuilding()) return;
    if (!this.captureCurrent()) return;
    const leave = await leaveExample();
    if (!leave.go) return;
    _lib = addDocument(_lib, makeDoc("Untitled", { ...EMPTY_GRAPH }, folder));
    dropExample(leave.drop);
    persist();
    notify();
    await loadGraph({ ...EMPTY_GRAPH });
  },

  /** Opens a seed. From the file tree (`asDocument`, into a folder) it is a document at once; from the seed menus, an
   *  example link or first run it is an example: kept out of the file tree, dropped when left unchanged, and asked
   *  about when left changed. */
  async newFromTemplate(seedId: SeedId, folder?: string, opts?: { asDocument?: boolean }): Promise<void> {
    const seed = SEEDS[seedId];
    if (!seed) return;
    if (isGraphRebuilding()) return;
    if (!this.captureCurrent()) return;
    const leave = await leaveExample();
    if (!leave.go) return;
    const doc = makeDoc(seed.label, seed.graph, folder);
    if (!opts?.asDocument) doc.seed = { id: seedId, fingerprint: graphFingerprint(seed.graph) };
    _lib = addDocument(_lib, doc);
    dropExample(leave.drop);
    persist();
    notify();
    // The load's normalized form is adopted, not an edit; the fingerprint is taken from it.
    if (await loadCurrent(seed.graph)) {
      const cur = getCurrent(_lib);
      if (cur?.seed) {
        _lib = { ..._lib, documents: _lib.documents.map((d) => (d.id === cur.id ? { ...d, seed: { id: seedId, fingerprint: graphFingerprint(d.graph) } } : d)) };
        persist();
      }
    }
  },

  /** Opens a new document holding `graph`, the user's own. */
  async newFromGraph(graph: SavedGraph, name: string): Promise<void> {
    if (isGraphRebuilding()) return;
    if (!this.captureCurrent()) return;
    const leave = await leaveExample();
    if (!leave.go) return;
    const prevId = _lib.currentId;
    _lib = addDocument(_lib, makeDoc(uniqueName(_lib, name), graph));
    dropExample(leave.drop);
    persist();
    notify();
    await showCurrentSafe(prevId);
  },

  async open(id: string): Promise<void> {
    if (id === _lib.currentId) return;
    if (isGraphRebuilding()) return;
    if (!this.captureCurrent()) return;
    const leave = await leaveExample();
    if (!leave.go) return;
    const prevId = _lib.currentId;
    _lib = setCurrent(_lib, id);
    dropExample(leave.drop);
    persist();
    notify();
    await showCurrentSafe(prevId);
  },

  saveAs(name: string): void {
    if (isGraphRebuilding()) return;
    if (!this.captureCurrent()) return;
    const g = serializeGraph() ?? { ...EMPTY_GRAPH };
    // Saving an example under a name keeps the copy; the example itself is done with.
    const example = getCurrent(_lib)?.seed ? _lib.currentId ?? undefined : undefined;
    _lib = addDocument(_lib, makeDoc(name.trim() || "Untitled", g));
    dropExample(example);
    persist();
    notify();
  },

  rename(id: string, name: string): void {
    _lib = renameDocument(_lib, id, name);
    persist();
    notify();
  },

  renameCurrent(name: string): void {
    if (_lib.currentId) this.rename(_lib.currentId, name);
  },

  async duplicate(id: string = _lib.currentId ?? ""): Promise<void> {
    const src = _lib.documents.find((d) => d.id === id);
    if (!src) return;
    if (isGraphRebuilding()) return;
    if (!this.captureCurrent()) return;
    const prevId = _lib.currentId;
    _lib = duplicateDocument(_lib, id, newId(), uniqueName(_lib, `${src.name} copy`));
    // A duplicated example lives on as the copy, a document.
    if (src.seed) dropExample(src.id);
    persist();
    notify();
    await showCurrentSafe(prevId);
  },

  async remove(id: string): Promise<void> {
    if (isGraphRebuilding()) return;
    const wasCurrent = id === _lib.currentId;
    _lib = removeDocument(_lib, id);
    if (_lib.documents.length === 0) {
      _lib = addDocument(_lib, makeDoc("Untitled", { ...EMPTY_GRAPH }));
      persist();
      notify();
      await loadGraph({ ...EMPTY_GRAPH });
      return;
    }
    persist();
    notify();
    if (wasCurrent) await showCurrentSafe();
  },

  async importAsDocument(graph: SavedGraph, name: string, filePath?: string, folder?: string, stamp?: FileStamp): Promise<void> {
    if (isGraphRebuilding()) return;
    // A file the load gates refuse could never open, so it never becomes a library entry.
    const refusal = loadRefusal(graph);
    if (refusal) {
      pushNotice(refusal, "error", 0);
      return;
    }
    if (!this.captureCurrent()) return;
    // A file a document already keeps opens that document: a second copy bound to it would overwrite the first.
    const bound = filePath ? this.documentAt(filePath) : undefined;
    if (bound) { await this.open(bound.id); return; }
    const leave = await leaveExample();
    if (!leave.go) return;
    const prevId = _lib.currentId;
    graph = asForeign(graph);
    const doc = makeDoc(name, graph, folder);
    if (filePath) doc.filePath = filePath;
    if (stamp) doc.fileStamp = stamp;
    if (typeof graph.savedAt === "number") {
      // Another machine's clock, or a file's claim: never later than now, or edits until then would read as saved.
      const at = Math.min(graph.savedAt, Date.now());
      doc.fileSavedAt = at;
      doc.updatedAt = at;
    } else if (filePath) {
      doc.fileSavedAt = doc.updatedAt;
    }
    _lib = addDocument(_lib, doc);
    dropExample(leave.drop);
    persist();
    notify();
    if (!(await loadCurrent(graph)) && prevId) {
      _lib = setCurrent(_lib, prevId);
      persist();
      notify();
    }
  },
};

saveTimeStore.setProvider(() => {
  const cur = getCurrent(_lib);
  return { autosavedAt: cur?.updatedAt ?? null, fileSavedAt: cur?.fileSavedAt ?? null };
});
subscribe(saveTimeStore.bump);

export async function ensureFirstDocument(): Promise<void> {
  await documentStore.newFromTemplate(DEFAULT_SEED_ID);
}
