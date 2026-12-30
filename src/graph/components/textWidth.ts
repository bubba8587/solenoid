// [[C100]] chartIsAValue; tree/specs/computation/chart-figures.md § How wide text is. The one place that says how wide a
// text draws: measured on a canvas in the app's own face. Anything that keeps room for text or cuts it to fit asks here.
import { useSyncExternalStore } from "react";

type Face = "sans" | "mono";
export interface TextStyle { weight?: number; face?: Face }

/** The app's own face, the first family of `--font-sans` or `--font-mono`: a canvas names only it, so no other face can stand in. */
function appFamily(face: Face, within: unknown = document.documentElement): string {
  const el = within instanceof Element ? within : document.documentElement;
  return getComputedStyle(el).getPropertyValue(face === "mono" ? "--font-mono" : "--font-sans").split(",")[0].trim();
}

/** A canvas font in the face its canvas sits under (`within`: the canvas, so a page's `--font-sans` reaches it), since a
 *  canvas can't read a CSS variable itself. */
export function canvasFont(weight: number, px: number, face: Face = "sans", within?: unknown): string {
  return `${weight} ${px}px ${appFamily(face, within)}`;
}

// A canvas uses whatever face is loaded at that moment, and the bundled faces load asynchronously; so a canvas figure
// waits for both faces, the Latin and Latin Extended glyphs included, and what was measured before them is forgotten.
const FACE_SAMPLE = "0123456789 AaBbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUuVvWwXxYyZz .,:;%+-·…éüñçłő";
let facesReady = false;
const faceSubs = new Set<() => void>();
function subscribeFaces(cb: () => void) {
  faceSubs.add(cb);
  if (!facesReady && faceSubs.size === 1) {
    void Promise.all((["sans", "mono"] as const).map((f) => document.fonts.load(canvasFont(500, 12, f), FACE_SAMPLE)))
      .finally(() => { facesReady = true; known.clear(); faceSubs.forEach((f) => f()); });
  }
  return () => { faceSubs.delete(cb); };
}
/** False until the app's faces are loaded. A canvas figure paints only once it is true, and a figure that keeps room for
 *  text draws again then. */
export function useAppFaces(): boolean {
  return useSyncExternalStore(subscribeFaces, () => facesReady, () => false);
}

/** Atkinson Mono's advance, the same for every character. */
const MONO_EM = 27 / 42;
/** An average letter of the sans face, where there is no canvas to ask (a test, a server). */
const SANS_EM = 0.6;
/** Measured at this size and scaled, so one text is measured once for every size it is drawn at. */
const AT = 100;
const KEEP = 20_000;
const known = new Map<string, number>();
let pen: CanvasRenderingContext2D | null | undefined;
let penWeight = 0;

/** How wide `text` draws at `px`. */
export function textWidth(text: string, px: number, { weight = 400, face = "sans" }: TextStyle = {}): number {
  if (face === "mono") return monoWidth(text.length, px);
  if (pen === undefined) pen = typeof document !== "undefined" && typeof document.createElement === "function" ? document.createElement("canvas").getContext("2d") : null;
  if (!pen) return text.length * SANS_EM * px;
  const key = `${weight} ${text}`;
  let em = known.get(key);
  if (em === undefined) {
    if (known.size >= KEEP) known.clear();
    if (penWeight !== weight || known.size === 0) { pen.font = canvasFont(weight, AT); penWeight = weight; }
    em = pen.measureText(text).width / AT;
    known.set(key, em);
  }
  return em * px;
}

/** How wide `chars` characters of the mono face draw at `px`. */
export const monoWidth = (chars: number, px: number): number => chars * MONO_EM * px;

/** Of many texts, only this many of the longest are measured: the widest is one of them. */
const LONGEST = 40;
/** The width of the widest of `texts` at `px`; 0 for none. */
export function widestText(texts: Iterable<string>, px: number, style?: TextStyle): number {
  const all = [...new Set(texts)];
  const few = all.length > LONGEST ? all.sort((a, b) => b.length - a.length).slice(0, LONGEST) : all;
  return few.reduce((m, t) => Math.max(m, textWidth(t, px, style)), 0);
}

/** `text`, or as much of it as `max` holds with an ellipsis, by any `measure`. At least one letter stays. */
export function cutText(text: string, max: number, measure: (t: string) => number): string {
  if (measure(text) <= max) return text;
  const letters = [...text];
  let lo = 1, hi = Math.max(1, letters.length - 1);
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (measure(`${letters.slice(0, mid).join("")}…`) <= max) lo = mid; else hi = mid - 1; }
  return `${letters.slice(0, lo).join("").trimEnd()}…`;
}

export const fitText = (text: string, px: number, max: number, style?: TextStyle): string => cutText(text, max, (t) => textWidth(t, px, style));

/** The widest of `texts` in the font `ctx` is set to, for a canvas whose page may bring a face of its own. */
export const widestOn = (ctx: { measureText(t: string): { width: number } }, texts: Iterable<string>): number => {
  let m = 0;
  for (const t of texts) m = Math.max(m, ctx.measureText(t).width);
  return m;
};
