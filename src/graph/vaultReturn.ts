// [[B1]] obsidianBet; tree/specs/integrations/vault-read.md § Coming back to the app: a vault read into the graph is read
// again when its notes have changed, once the author comes back from writing them and once a card here has written some.
import { everyNode } from "./activeGraph";
import { refreshConnection } from "./connectionStore";

/** A card that reads files it can tell have changed. */
export interface RereadsFiles { id: string; filesChanged(): Promise<boolean> }
const rereads = <T,>(n: T): n is T & RereadsFiles => typeof (n as Partial<RereadsFiles>).filesChanged === "function";

let looking: Promise<void> | null = null;

/** Every card whose files have changed reads them again; one look at a time. */
export function rereadChanged(): Promise<void> {
  return (looking ??= (async () => {
    try {
      // A vault that can't be reached is no change: what was read last stays until it is back.
      for (const n of [...everyNode()].filter(rereads)) if (await n.filesChanged().catch(() => false)) await refreshConnection(n.id);
    } finally { looking = null; }
  })());
}

let started = false;
/** Looks whenever the window comes back to the front. */
export function startVaultReturn(): void {
  if (started) return;
  started = true;
  window.addEventListener("focus", () => void rereadChanged());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void rereadChanged(); });
}
