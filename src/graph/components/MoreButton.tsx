// What a figure or a card has no room for is one press away: a "+12 more" always opens the rest, as a list under it or as
// the bigger view.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { moreText } from "./figureRoom";
import { useDismissOnOutside } from "./useDismissOnOutside";
import { useHangUnder } from "./columnHeadControls";
import "./moreButton.css";

const stop = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();

/** `n` more, in a bigger view the press opens. */
export function MoreButton({ n, fs = 1, title, onOpen }: { n: number; fs?: number; title: string; onOpen: () => void }) {
  return (
    <button type="button" className="sol-more-btn nodrag" style={{ fontSize: 9 * fs }} title={title}
      onPointerDown={stop} onMouseDown={stop} onDoubleClick={stop} onClick={(e) => { e.stopPropagation(); onOpen(); }}>
      {moreText(n)}
    </button>
  );
}

/** `n` more, in a panel that lists everything (`children`), the ones already shown included. */
export function MoreList({ n, fs = 1, title, children }: { n: number; fs?: number; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useDismissOnOutside(open, () => setOpen(false), [btnRef, panelRef]);
  const style = useHangUnder(open, btnRef, panelRef, "left");
  // The panel hangs on the page, so a wheel on the canvas would leave it behind.
  useEffect(() => {
    if (!open) return;
    const away = (e: WheelEvent) => { if (!panelRef.current?.contains(e.composedPath()[0] as Node)) setOpen(false); };
    window.addEventListener("wheel", away, { capture: true, passive: true });
    return () => window.removeEventListener("wheel", away, true);
  }, [open]);
  return (
    <>
      <button ref={btnRef} type="button" className="sol-more-btn nodrag" style={{ fontSize: 9 * fs }} title={title}
        aria-haspopup="dialog" aria-expanded={open}
        onPointerDown={stop} onMouseDown={stop} onDoubleClick={stop} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>
        {moreText(n)}
      </button>
      {open && createPortal(
        <div ref={panelRef} className="sol-more-panel" style={style} onPointerDown={stop} onMouseDown={stop} onClick={stop} onWheel={(e) => e.stopPropagation()}>{children}</div>,
        document.body,
      )}
    </>
  );
}
