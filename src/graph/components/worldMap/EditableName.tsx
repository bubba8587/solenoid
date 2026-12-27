// [[B19]] spreadsheetHabits: a name on the World surface that reads as text until pointed at, as a number on a Controls
// panel does, and changes on Enter or clickaway; and the way to its note in the author's vault.
import { useState } from "react";
import { UndoGlyph } from "../../touchActions";
import type { HexMapPayload } from "../../chartValue";
import { INVALID_DRAFT, useDraftCommit } from "../inlineInput";

/** The author's names for what a world holds. */
export interface WorldNames {
  /** The name a thing was made with, when the author has changed it. */
  made(name: string): string | undefined;
  /** An empty name goes back to the made one. Resolves to a sentence when a name can't be had, else null. */
  rename(what: "land" | "river" | "realm" | "settlement", from: string, to: string): Promise<string | null>;
}

/** What of a world a vault can hold a note about. */
export type NotedKind = "realm" | "settlement" | "river" | "landmass";

/** The author's vault, where there is one. */
export interface WorldNotes {
  open(path: string): void;
  /** A place is the tile itself, and has no name yet. */
  make(kind: NotedKind | "place", name: string, tile: number): void;
}

/** The note about a thing, if the vault has one: by its kind and its name, whatever the case, as the vault itself finds it. */
export function notePath(payload: Pick<HexMapPayload, "notes">, kind: NotedKind, name: string): string | undefined {
  const wanted = name.trim().toLowerCase();
  return payload.notes?.find((n) => n.kind === kind && n.name.trim().toLowerCase() === wanted)?.path;
}

/** Opens a thing's note, or starts one. */
export function NoteButton({ payload, kind, name, tile, notes }: { payload: HexMapPayload; kind: NotedKind; name: string; tile: number; notes?: WorldNotes }) {
  if (!notes) return null;
  const path = notePath(payload, kind, name);
  return (
    <button type="button" className="world-note" title={path ?? `A note about ${name} in your vault`} aria-label={`${path ? "Open" : "New"} note: ${name}`}
      onClick={() => (path ? notes.open(path) : notes.make(kind, name, tile))}>{path ? "Open Note" : "New Note"}</button>
  );
}

const WORD = { land: "Landmass", river: "River", realm: "Realm", settlement: "Settlement" } as const;

export function EditableName({ what, name, names }: { what: keyof typeof WORD; name: string; names?: WorldNames }) {
  const [refused, setRefused] = useState<string | null>(null);
  const made = names?.made(name);
  const say = async (to: string) => setRefused((await names?.rename(what, name, to)) ?? null);
  const field = useDraftCommit<string>(name, String, (t) => t.trim() || (made === undefined ? INVALID_DRAFT : ""), (to) => void say(to));
  if (!names) return <>{name}</>;
  return (
    <span className="world-name">
      <input className="world-name__field" aria-label={`${WORD[what]} name`} aria-invalid={refused !== null} spellCheck={false} size={Math.max(4, field.draft.length)}
        value={field.draft} onChange={(e) => { setRefused(null); field.setDraft(e.target.value); }} onBlur={field.onBlur}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") setRefused(null); field.onKeyDown(e); }} />
      {refused !== null && <span className="world-name__refused" role="alert">{refused}</span>}
      {refused === null && made !== undefined && (
        <span className="world-name__was">
          Was {made}
          <button type="button" title="Back to the made name" aria-label={`Back to ${made}`} onClick={() => void say("")}><UndoGlyph size={14} /></button>
        </span>
      )}
    </span>
  );
}
