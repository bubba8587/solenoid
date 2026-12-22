// [[B18]] safeToShare, [[live-connections#A file outside the data folder]]
// The files outside the data folder this user has picked on this computer. A document can name any file, so its word
// opens none: only the pick does, whichever document it was made in.
import { samePath } from "./documentStoreCore";
import { readSaved, writeSaved } from "./storeKit";

const KEY = "solenoid.pickedFiles";
const MOST = 500;

/** A path from the top of a disk. A network share (`\\server`) is never one: only naming it reaches another computer. */
export const isFullPath = (name: string): boolean => /^([a-z]:[\\/]|\/(?!\/))/i.test(name.trim());

function load(): string[] {
  try {
    const v: unknown = JSON.parse(readSaved(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((p): p is string => typeof p === "string") : [];
  } catch { return []; }
}

/** The user picked this file, in a dialog or with the system's Open with. */
export function allowPickedFile(path: string): void {
  writeSaved(KEY, JSON.stringify([path, ...load().filter((p) => !samePath(p, path))].slice(0, MOST)));
}

/** Compared as written, so a path that climbs back out of a picked one (`..`) is not it. */
export const isPickedFile = (path: string): boolean => load().some((p) => samePath(p, path.trim()));
