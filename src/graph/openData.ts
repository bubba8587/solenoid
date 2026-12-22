// [[C132]] workspaceTree, [[workspace-tree#Files opened from the system]]
// A table file the system's Open with hands the app: a new document holding a Local File card on it.
import { CURRENT_SAVE_VERSION } from "./persistenceCore";
import type { SavedGraph } from "./persistence";
import { getCsvFolder } from "./demoVault";
import { relativeTo } from "./chooseFile";
import { fileNameFromPath } from "./fileBridge";

export const isDataFile = (path: string): boolean => /\.(xlsx|xlsm|csv|parquet)$/i.test(path);

/** By its place in the data folder when it is there, as a pick in the card keeps it, else by its full path. */
export function documentOnFile(path: string): SavedGraph {
  const label = fileNameFromPath(path).replace(/\.[^.]+$/, "");
  const fileName = relativeTo(getCsvFolder(), path) || path;
  return { v: CURRENT_SAVE_VERSION, nodes: [{ id: "file", type: "LocalFileNode", x: 0, y: 0, init: { label, fileName } }], connections: [] };
}
