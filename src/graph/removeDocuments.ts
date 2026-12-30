// [[C132]] workspaceTree, [[D103]] folderOnDisk; [[workspace-tree#Acting on rows]]
// Taking documents out of Solenoid. One kept as a file is removed and its file stays; one that lives only in this
// browser is deleted, and the words say which.
import { documentStore } from "./documentStore";
import { diskBacked, flushToFiles } from "./desktopDocs";
import { requestConfirm } from "./confirmStore";
import { diskFiles } from "./diskFiles";

const fileOf = (id: string) => documentStore.list().find((d) => d.id === id);
/** Whether every one of these documents is still there, as a file, after it leaves the library. */
const stays = (ids: string[]): boolean => diskBacked() || (ids.length > 0 && ids.every((id) => !!fileOf(id)?.filePath));

export const removeLabel = (ids: string[]): string => (stays(ids) ? "Remove from Solenoid" : "Delete");
export const removeKeepsFiles = stays;

/** Asks, then takes the documents out with `drop`; edits their files don't have yet are written first. */
async function removeAll(ids: string[], question: string, note: string, drop: () => Promise<void>): Promise<boolean> {
  const label = stays(ids) ? "Remove" : "Delete";
  if (ids.length > 0 && !(await requestConfirm({ message: `${label} ${question}?\n${note}`, confirmLabel: label }))) return false;
  const lost = await flushToFiles(ids);
  if (lost.length > 0) {
    const ok = await requestConfirm({
      message: `The latest edits to ${lost.map((n) => `“${n}”`).join(", ")} couldn't be written to ${lost.length === 1 ? "its file" : "their files"}. Remove anyway and lose them?`,
      confirmLabel: "Remove",
    });
    if (!ok) return false;
  }
  if (diskBacked()) diskFiles.hide(ids.flatMap((id) => fileOf(id)?.filePath ?? []));
  await drop();
  return true;
}

const unsavedNote = (ids: string[]): string => (!diskBacked() && ids.some((id) => fileOf(id)?.unsaved) ? " Changes since the last save are lost." : "");

export function removeDocument(id: string): Promise<boolean> {
  const doc = fileOf(id);
  const note = stays([id])
    ? `Its file stays${doc?.filePath && diskBacked() ? `: ${doc.filePath}` : " where it is."}${unsavedNote([id])}`
    : "It's kept only in this browser, so this can't be undone.";
  return removeAll([id], `“${doc?.name ?? "this document"}”`, note, () => documentStore.remove(id));
}

/** The folder with everything in it; an empty one goes without a question. */
export function removeFolder(path: string): Promise<boolean> {
  const ids = documentStore.documentsIn(path);
  const n = ids.length;
  const note = stays(ids)
    ? `${n === 1 ? "Its file stays" : "Their files stay"} where ${n === 1 ? "it is" : "they are"}.${unsavedNote(ids)}`
    : `${n === 1 ? "It's" : "They're"} kept only in this browser, so this can't be undone.`;
  return removeAll(ids, `“${path.slice(path.lastIndexOf("/") + 1)}” and ${n === 1 ? "its document" : `its ${n} documents`}`, note, () => documentStore.removeFolder(path));
}
