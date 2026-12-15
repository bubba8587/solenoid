// A picture with a light and a dark version (`…-light.webp` / `…-dark.webp`): on a theme switch the one on screen stays
// until the other has loaded and decoded, then the new one fades in, so the slot never blanks or jumps.
import { useEffect, useRef, useState, type ImgHTMLAttributes } from "react";
import "./ThemedImg.css";

export function ThemedImg({ src, className = "", ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const [shown, setShown] = useState(src);
  const [swaps, setSwaps] = useState(0);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (src === shown) return;
    // A lazy picture not drawn yet just takes the new address: a switch shouldn't fetch every picture on the page.
    if (!ref.current?.complete || !ref.current.naturalWidth) { setShown(src); return; }
    let live = true;
    const next = new Image();
    next.src = src;
    next.decode().catch(() => {}).then(() => { if (live) { setShown(src); setSwaps((n) => n + 1); } });
    return () => { live = false; };
  }, [src, shown]);
  return <img key={swaps} ref={ref} {...rest} src={shown} className={`${className}${swaps ? " sol-themed-img--in" : ""}`.trim()} />;
}
