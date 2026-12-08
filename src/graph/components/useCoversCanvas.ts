// [[A1]] visualGraphCalculator, [[html-in-canvas#The GPU texture budget]]
import { useEffect, useRef } from "react";
import { canvasCover } from "../canvasCover";

/** A full-screen surface over the canvas (a Dashboard's board, an HTML Page) stops the canvas painting while it covers
 *  it: `html.sol-canvas-covered` hides it (`visibility`, so the cards still measure as they recompute). It also joins
 *  `canvasCover`, so the canvas keyboard stands down and `revealCanvas` can `close` it. */
export function useCoversCanvas(covering: boolean, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!covering) return;
    const root = document.documentElement;
    root.classList.add("sol-canvas-covered");
    const leave = canvasCover.add(() => closeRef.current());
    return () => { leave(); if (!canvasCover.covered()) root.classList.remove("sol-canvas-covered"); };
  }, [covering]);
}
