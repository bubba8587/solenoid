// [[mcp-server#Reading a saved graph]], [[B13]] aiInScope, [[B18]] safeToShare
// Tells an AI app which of the graphs in its own folder is on screen, and which cards are selected. It says nothing of
// a document kept anywhere else but that one is open.
import { dirOfPath, documentsDir, fileNameFromPath, joinPath, homeDocumentsDir, listVaultFiles, pathExists, writeTextFilePath } from "./fileBridge";
import { documentStore } from "./documentStore";
import { pushNotice } from "./noticeStore";
import { pathUnder } from "./documentStoreCore";
import { nodeNameStore } from "./nodeNameStore";
import { getEditor } from "./process";
import { settingsStore } from "./settingsStore";
import { createNotifier } from "./storeKit";

/** Told again this often while nothing changes, so a reader can tell the app has closed. */
const HEARTBEAT_MS = 30_000;
/** How often to look for the folder where there is none: it appears when the AI app first starts its server. */
const LOOK_EVERY_MS = 30_000;

/** The server's own folder inside the graphs folder. */
const OWN = "_solenoid";
const FILES_EVERY_MS = 2_000;
const SEEN_KEY = "solenoid.agentFiles";

const { notify, subscribe, version } = createNotifier();
/** Whether an AI app has set up its folder here, for the settings that only then mean anything. */
export const agentFolder = { subscribe, version, found: (): boolean => _root !== null };

let _root: string | null = null;
let _lookedAt = 0;
let _told = "";
let _toldAt = 0;
let _busy = false;

async function agentRoot(): Promise<string | null> {
  if (_root || Date.now() - _lookedAt < LOOK_EVERY_MS) return _root;
  _lookedAt = Date.now();
  for (const documents of new Set([await documentsDir(), await homeDocumentsDir()])) {
    const root = await joinPath(documents, "Solenoid", "Claude");
    if (await pathExists(await joinPath(root, OWN))) { _root = root; notify(); return root; }
  }
  return null;
}

let _seen: Set<string> | null = null;
let _filesAt = 0;

/** Says so when the AI app has saved a new graph, those saved while this app was closed included. */
async function tellNewFiles(root: string): Promise<void> {
  if (Date.now() - _filesAt < FILES_EVERY_MS) return;
  _filesAt = Date.now();
  const files = (await listVaultFiles(root, 3, (name) => name.endsWith(".json"))).filter((f) => !f.startsWith(`${OWN}/`));
  // A folder that can't be read lists as empty, and must not make every graph in it new the next time.
  if (!files.length) return;
  if (!_seen) {
    const kept = localStorage.getItem(SEEN_KEY);
    _seen = new Set(kept ? JSON.parse(kept) as string[] : files);
  }
  const fresh: string[] = [];
  for (const f of files) if (!_seen.has(f)) { const path = await joinPath(root, ...f.split("/")); if (!documentStore.documentAt(path)) fresh.push(path); }
  const now = JSON.stringify(files);
  if (now !== JSON.stringify([..._seen]) || localStorage.getItem(SEEN_KEY) === null) localStorage.setItem(SEEN_KEY, now);
  _seen = new Set(files);
  if (!fresh.length) return;
  const { openFilePathAsDocument, openFromDisk } = await import("./fileSession");
  if (fresh.length === 1) {
    const name = fileNameFromPath(fresh[0]);
    pushNotice(`“${name}” is new in the Claude folder.`, "info", 20_000, { label: "Open", onClick: () => void openFilePathAsDocument(fresh[0]) });
  } else pushNotice(`${fresh.length} graphs are new in the Claude folder.`, "info", 20_000, { label: "Open…", onClick: () => void openFromDisk(root) });
}

let _access: string | null = null;

/** Writes which folders the user lets the AI app's graphs read. It sits beside the AI app's folder and not in it, so
 *  nothing that can write there can let itself into more. With nothing ever allowed there is no file. */
async function tellAccess(root: string): Promise<void> {
  const vault = settingsStore.get("claudeReadsVault") && settingsStore.get("obsidianVault");
  const data = settingsStore.get("claudeReadsData") && settingsStore.get("csvFolder");
  const now = JSON.stringify({ ...(vault ? { vault } : {}), ...(data ? { data } : {}) });
  if (now === _access) return;
  const file = await joinPath(await dirOfPath(root), "Claude access.json");
  if (now !== "{}" || (await pathExists(file))) await writeTextFilePath(file, now);
  _access = now;
}

/** Whether a document's file is one the AI app edits, once its folder has been found. */
export const isAgentFile = (file: string | undefined): boolean => _root !== null && file !== undefined && pathUnder(_root, file) !== null;

export async function tellAgentFolder(openFile: string | undefined): Promise<void> {
  if (_busy) return;
  _busy = true;
  try {
    const root = await agentRoot();
    if (!root) return;
    await tellNewFiles(root);
    await tellAccess(root);
    const file = openFile ? pathUnder(root, openFile) : null;
    const selected = file === null ? [] : (getEditor()?.getNodes() ?? [])
      .filter((n) => (n as { selected?: boolean }).selected === true)
      .map((n) => nodeNameStore.get(n.id)).filter((n) => n !== undefined);
    const now = JSON.stringify({ file, selected });
    if (now === _told && Date.now() - _toldAt < HEARTBEAT_MS) return;
    await writeTextFilePath(await joinPath(root, OWN, "open.json"), JSON.stringify({ file, selected, at: Date.now() }));
    _told = now;
    _toldAt = Date.now();
  } catch {
    // The folder went, or can't be written: look for it again.
    _root = null;
  } finally { _busy = false; }
}
