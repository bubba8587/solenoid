// [[C100]] chartIsAValue; DESIGN.md § Buttons. What a figure or a card has no room for is one press away: a "+12 more" always opens the rest, as a list under it or as
// the bigger view.
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FullFigure, LeftOutSlot, moreText } from "./figureRoom";
import { useDismissOnOutside } from "./useDismissOnOutside";
import { useHangUnder } from "./columnHeadControls";
import "./moreButton.css";

const stop = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();

export const ExpandIcon = ({ size = 11 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />
  </svg>
);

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

/** Opens a figure bigger, from an element inside it. */
export type OnExpand = (from: Element | null) => void;

/** Tells the Expand button beside this figure that `n` things were left out. False where there is none, or the popup is
 *  already open: the figure then shows its own way to them. */
export function useLeftOut(n: number): boolean {
  const slot = useContext(LeftOutSlot);
  const full = useContext(FullFigure);
  const say = full ? null : slot;
  useEffect(() => {
    if (!say) return;
    say(n);
    return () => say(0);
  }, [say, n]);
  return !!say;
}

/** A figure's way to what it left out: the Expand button's count, or a button of its own in the same corner where there
 *  is no Expand. `items` lists every one in place; else the press opens the figure bigger. The figure is its positioning
 *  context. */
export function FigureMore({ n, fs, top, items, title, onExpand }: {
  n: number; fs: number; top: number; title: string;
  items?: () => { name: string; value: string; color?: string }[]; onExpand?: OnExpand;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const told = useLeftOut(n);
  if (told || n <= 0 || (!items && !onExpand)) return null;
  return (
    <div ref={ref} style={{ position: "absolute", top, right: 2, lineHeight: 1, zIndex: 1 }}>
      {items ? <MoreList n={n} fs={fs} title={title}><ItemList items={items} /></MoreList>
        : <MoreButton n={n} fs={fs} title={title} onOpen={() => onExpand?.(ref.current)} />}
    </div>
  );
}

const LIST_PAGE = 200;
function ItemList({ items }: { items: () => { name: string; value: string; color?: string }[] }) {
  const [all] = useState(items);
  const [shown, setShown] = useState(LIST_PAGE);
  return (
    <>
      {all.slice(0, shown).map((d, k) => (
        <div key={k} style={{ display: "flex", alignItems: "center", gap: 5 }}>
          {d.color && <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: d.color, flex: "none" }} />}
          <span>{d.name}</span>
          <span style={{ marginLeft: "auto", paddingLeft: 14, fontFamily: "var(--font-mono)", color: "var(--text-dim)" }}>{d.value}</span>
        </div>
      ))}
      {all.length > shown && <div style={{ paddingTop: 4 }}><MoreButton n={all.length - shown} title="Show more" onOpen={() => setShown(shown + LIST_PAGE)} /></div>}
    </>
  );
}
