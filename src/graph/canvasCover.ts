// [[A1]] visualGraphCalculator (module-singleton store, storeKit), [[layout-chrome#The z-index ladder]]
// A surface that covers the canvas (a Dashboard's board, an HTML Page) while the bars stay usable. Nothing may act on
// the canvas unseen behind it: the canvas keyboard stands down, and a tool that shows its work on the canvas (the
// Navigator, Find, the Inspector, Add node) closes the cover first.
import { createNotifier } from "./storeKit";

const covers = new Set<() => void>();
const { notify, subscribe, version } = createNotifier();

export const canvasCover = {
  subscribe,
  version,
  covered: (): boolean => covers.size > 0,
  /** `close` takes the surface away; the returned function says it has gone. */
  add(close: () => void): () => void {
    covers.add(close);
    notify();
    return () => { if (covers.delete(close)) notify(); };
  },
};

/** Close whatever covers the canvas, so what comes next happens where it can be seen. */
export function revealCanvas(): void {
  for (const close of [...covers]) close();
}
