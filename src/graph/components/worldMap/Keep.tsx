// [[B1]] obsidianBet, [[components#The design system]]: keeping what a world holds, on the World surface: the pin on anything
// with a name, and the tab of what is kept, each with its story, on its way to the vault.
import { memo, useState, type ReactNode } from "react";
import type { HexMapPayload } from "../../chartValue";
import type { KeptThing } from "../../nodes/world";
import type { KeptKind } from "../../worldKeep";
import { BookIcon, ChevronRightIcon, PinIcon } from "../Icons";
import { notePath, type NotedKind, type WorldNotes } from "./EditableName";
import { byKind, storyOf, type WorldKeep } from "./kept";

/** Keeping, as everything beside the map asks for it. */
export interface Keeper {
  /** Null for what can't be kept. */
  state(kind: KeptKind, name: string): "kept" | "free" | null;
  /** `of` is the town of a building kept before, wherever the maps are now. */
  toggle(kind: KeptKind, name: string, of?: string): void;
  /** Its note in the vault, if it has one. */
  note(kind: KeptKind, name: string, of?: string): string | undefined;
  /** Opens a note; absent with no vault of the author's own. */
  open?(path: string): void;
}

const NOTED: ReadonlySet<KeptKind> = new Set<KeptKind>(["realm", "settlement", "river", "landmass", "faith"] satisfies NotedKind[]);

/** What to do about a thing with a name: keep it, open the note it has already, or start one by hand. Small, it is the pin
 *  alone, for a line in a list. */
export function Marks({ kind, name, tile = 0, payload, keeper, notes, small = false }: {
  kind: KeptKind; name: string; tile?: number; payload: Pick<HexMapPayload, "notes">; keeper?: Keeper; notes?: WorldNotes; small?: boolean;
}): ReactNode {
  const path = keeper ? keeper.note(kind, name) : notePath(payload, kind, name), open = keeper?.open ?? notes?.open;
  if (path !== undefined) {
    if (small) return open && <button type="button" className="world-keep world-keep--noted" title="Open its note" aria-label={`Open note: ${name}`} onClick={() => open(path)}><BookIcon size={13} /></button>;
    return open ? <button type="button" className="world-note" title={path} aria-label={`Open note: ${name}`} onClick={() => open(path)}>Open Note</button> : <span className="world-noted">Has a note</span>;
  }
  const state = keeper?.state(kind, name) ?? null, kept = state === "kept";
  return (
    <span className="world-marks">
      {!small && notes && NOTED.has(kind) && <button type="button" className="world-note" title="A note about it in your vault, to write yourself" aria-label={`New note: ${name}`} onClick={() => notes.make(kind as NotedKind, name, tile)}>New Note</button>}
      {keeper && state && (
        <button type="button" className={`world-keep${small ? "" : " world-keep--named"}`} aria-pressed={kept} aria-label={`Keep ${name}`} title={kept ? "Let it go" : "Keep it, with its story, for your vault"} onClick={() => keeper.toggle(kind, name)}>
          <PinIcon size={small ? 13 : 12} />{!small && (kept ? "Kept" : "Keep")}
        </button>
      )}
    </span>
  );
}

const keyOf = (k: Pick<KeptThing, "kind" | "name" | "of">): string => `${k.kind}|${k.name}|${k.of ?? ""}`;

/** Everything kept, a list a kind, and the way to the vault. */
export const KeptPanel = memo(function KeptPanel({ keep, keeper, open, onOpen, onGo, onName }: {
  keep: WorldKeep; keeper: Keeper; /** Whose story is open. */ open: KeptThing | null; onOpen(k: KeptThing | null): void;
  onGo(k: KeptThing): void;
  /** A name in a story, gone to. */
  onName(name: string): void;
}) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const put = async () => {
    setBusy(true);
    setSaid("");
    try { setSaid(await keep.write()); } catch (e) { console.error("[solenoid] writing what is kept failed", e); setSaid("The notes couldn't be written"); }
    setBusy(false);
  };
  if (keep.list.length === 0) return <p className="world-kept__none">Keep a town, a ruler or a battle, and its story becomes a note in your vault.</p>;
  return (
    <>
      <div className="world-surface__scroll world-surface__tile world-kept">
        {byKind(keep.list).map(({ kind, label, things }) => (
          <section key={kind}>
            <h4>{label}</h4>
            <ul>{things.map((k) => {
              const shown = open !== null && keyOf(open) === keyOf(k), path = keeper.note(k.kind, k.name, k.of ?? ""), { open: openNote } = keeper;
              return (
                <li key={keyOf(k)}>
                  <div className="world-kept__row">
                    <button type="button" className="world-kept__more" aria-expanded={shown} title="Its story" aria-label={`Story of ${k.name}`} onClick={() => onOpen(shown ? null : k)}><ChevronRightIcon size={13} /></button>
                    <button type="button" className="world-kept__name" title="Show it on the map" onClick={() => onGo(k)}>{k.name}{k.of && <small>{k.of}</small>}</button>
                    {path !== undefined && (openNote ? <button type="button" className="world-note" title={path} aria-label={`Open note: ${k.name}`} onClick={() => openNote(path)}>Open Note</button> : <span className="world-noted">Has a note</span>)}
                    <button type="button" className="world-keep" aria-pressed="true" aria-label={`Keep ${k.name}`} title={path === undefined ? "Let it go" : "Let it go here; its note stays"} onClick={() => keeper.toggle(k.kind, k.name, k.of ?? "")}><PinIcon size={13} /></button>
                  </div>
                  {shown && <Story text={k.text} onName={onName} />}
                </li>
              );
            })}</ul>
          </section>
        ))}
      </div>
      <div className="world-kept__foot">
        <button type="button" className="world-goin" disabled={busy} title={keep.writes ? "A note for each thing kept" : "Adds a Write to Obsidian card for them"} onClick={() => void put()}>{busy ? "Writing" : "Put in Vault"}</button>
        {said && <p role="status">{said}</p>}
      </div>
    </>
  );
});

function Story({ text, onName }: { text: string; onName(name: string): void }) {
  const blocks = storyOf(text);
  if (blocks.length === 0) return <p className="world-kept__none">Nothing told yet</p>;
  return (
    <div className="world-story">
      {blocks.map((b, i) => {
        const says = b.says.map((s, j) => (s.as === "link" ? <button key={j} type="button" className="world-link" onClick={() => onName(s.text)}>{s.text}</button> : s.as === "bold" ? <strong key={j}>{s.text}</strong> : s.text));
        return b.is === "heading" ? <h5 key={i}>{says}</h5> : <p key={i} className={b.is === "item" ? "world-story__item" : undefined}>{says}</p>;
      })}
    </div>
  );
}
