// [[A1]] visualGraphCalculator, [[html-in-canvas#The GPU texture budget]], [[layout-chrome#The z-index ladder]]
import { useEffect, useRef } from "react";
import { canvasCover } from "../canvasCover";

/** A surface over the canvas joins `canvasCover` while it is up: the canvas keyboard stands down, and `revealCanvas`
 *  can `close` it. A floating Report or Note window, which lets the canvas show through its backdrop, uses this alone. */
export function useCanvasCover(covering: boolean, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => (covering ? canvasCover.add(() => closeRef.current()) : undefined), [covering]);
}

/** A full-screen surface over the canvas (a Dashboard's board, an HTML Page) also stops the canvas painting while it
 *  covers it: `html.sol-canvas-covered` hides it (`visibility`, so the cards still measure as they recompute). */
let painting = 0;

export function useCoversCanvas(covering: boolean, close: () => void): void {
  useCanvasCover(covering, close);
  useEffect(() => {
    if (!covering) return;
    const root = document.documentElement;
    painting++;
    root.classList.add("sol-canvas-covered");
    return () => { if (--painting === 0) root.classList.remove("sol-canvas-covered"); };
  }, [covering]);
}
