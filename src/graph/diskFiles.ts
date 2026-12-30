// [[C132]] workspaceTree, [[workspace-tree#Files no document holds yet]]
// The graph files under the Documents folder that no document in the library holds: an AI app's, or one copied in by
// hand. The Files tree lists them, and opening one gives it its document.
import { diskBacked, docsRoot } from "./desktopDocs";
import { documentStore } from "./documentStore";
import { fileTime, joinPath, listVaultFiles, readTextFilePath } from "./fileBridge";
import { createNotifier } from "./storeKit";

export interface DiskFile { path: string; name: string; folder: string }

const EVERY_MS = 4_000;
const HIDDEN_KEY = "solenoid.hiddenFiles";
/** A folder deeper than this under the Documents folder is some other program's. */
const DEPTH = 6;

let _files: DiskFile[] = [];
let _started = false;
/** Whether a file is a graph, by its path and the time it was written, so each version is read once. */
const _isGraph = new Map<string, { time: number | null; graph: boolean }>();
const { notify, subscribe, version } = createNotifier();

const hidden = (): string[] => { try { return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]") as string[]; } catch { return []; } };
const hide = (paths: string[]): void => { try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(paths)); } catch { /* private mode */ } };

async function isGraph(path: string): Promise<boolean> {
  const time = await fileTime(path), known = _isGraph.get(path);
  if (known && known.time === time) return known.graph;
  let graph = false;
  try {
    const g = JSON.parse(await readTextFilePath(path)) as { nodes?: unknown; connections?: unknown } | null;
    graph = Array.isArray(g?.nodes) && Array.isArray(g.connections);
  } catch { /* half written, or not JSON */ }
  _isGraph.set(path, { time, graph });
  return graph;
}

async function look(): Promise<void> {
  const root = await docsRoot(), out: DiskFile[] = [], gone = new Set(hidden());
  for (const rel of await listVaultFiles(root, DEPTH, (name) => name.toLowerCase().endsWith(".json"))) {
    const parts = rel.split("/");
    // The AI app's server keeps its own files under this name.
    if (parts.includes("_solenoid")) continue;
    const path = await joinPath(root, ...parts);
    if (gone.has(path) || documentStore.documentAt(path) || !(await isGraph(path))) continue;
    out.push({ path, name: parts[parts.length - 1].replace(/\.json$/i, ""), folder: parts.slice(0, -1).join("/") });
  }
  if (JSON.stringify(out) === JSON.stringify(_files)) return;
  _files = out;
  notify();
}

export const diskFiles = {
  subscribe,
  version,
  /** Those no document has taken since the last look. */
  list: (): DiskFile[] => _files.filter((f) => !documentStore.documentAt(f.path)),
  /** Files the user took out of Solenoid stay out of the tree until they are opened again. */
  hide: (paths: string[]): void => { hide([...new Set([...hidden(), ...paths])]); },
  unhide: (path: string): void => { const h = hidden(); if (h.includes(path)) hide(h.filter((p) => p !== path)); },
};

export function startDiskFiles(): void {
  if (_started || !diskBacked()) return;
  _started = true;
  const run = async () => {
    if (document.visibilityState === "visible") await look().catch((e) => console.error("[solenoid] listing the Documents folder failed", e));
    setTimeout(() => void run(), EVERY_MS);
  };
  void run();
}
