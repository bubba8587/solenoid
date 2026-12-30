// [[C100]] chartIsAValue; tree/specs/computation/chart-figures.md § Combined pieces.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { isCombined, partsBySize, pieceName, type Combined, type Part } from "./combineSmall";
import { ItemList } from "./MoreButton";
import { useDismissOnOutside } from "./useDismissOnOutside";
import { useEscapeLayer } from "./escapeLayers";

/** How strong the theme's dim ink is in a lone combined piece's gray. */
export const COMBINED_SHADE = 0.62;
const COMBINED_FILL = `color-mix(in srgb, var(--text-dim) ${COMBINED_SHADE * 100}%, var(--surface))`;

/** The colors of `drawn`'s combined pieces. One beside named pieces is gray, being no category of its own (null here, for
 *  a canvas to mix); several, split by size, take the palette's colors the named ones left. */
export function combinedColor(drawn: readonly Part[], colors: readonly string[]): (p: Part) => string | null {
  if (drawn.filter(isCombined).length < 2) return () => null;
  const used = new Set(drawn.filter((p) => !isCombined(p)).map((p) => p.i % colors.length));
  const free = colors.filter((_, k) => !used.has(k));
  const from = free.length ? free : colors;
  return (p) => from[(-1 - p.i) % from.length];
}
export const combinedFill = (color: string | null): string => color ?? COMBINED_FILL;

/** Opens a combined piece as a figure of its own; `from` is the element pressed. */
export type OnDrill = (piece: Combined, nameOf: (i: number) => string, from: Element | null) => void;

const stop = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();
export const shareText = (share: number): string => {
  const pct = share * 100;
  return `${pct > 0 && pct < 0.1 ? "<0.1" : Math.round(pct * 10) / 10}%`;
};

/** What a press on a combined piece shows: its total and share, what is in it, and Drill In. `press` goes on the piece. */
export function useCombinedPanel({ total, nameOf, text, onDrill }: {
  total: number; nameOf: (i: number) => string; text: (v: number) => string; onDrill?: OnDrill;
}): { press: (at: { clientX: number; clientY: number; target: EventTarget }, piece: Combined) => void; panel: ReactNode } {
  const [open, setOpen] = useState<{ x: number; y: number; piece: Combined; from: Element | null } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useDismissOnOutside(!!open, () => setOpen(null), [ref]);
  useEscapeLayer(!!open, () => setOpen(null));
  useEffect(() => {
    if (!open) return;
    const away = (e: WheelEvent) => { if (!ref.current?.contains(e.composedPath()[0] as Node)) setOpen(null); };
    window.addEventListener("wheel", away, { capture: true, passive: true });
    return () => window.removeEventListener("wheel", away, true);
  }, [open]);
  const piece = open?.piece;
  // One part alone is all there is to it: no list, and nothing to drill into.
  const lone = piece?.rows.length === 1;
  return {
    // The card, not the piece pressed, which the press redraws.
    press: (at, p) => setOpen({ x: at.clientX, y: at.clientY, piece: p, from: at.target instanceof Element ? at.target.closest(".solenoid-node") ?? at.target : null }),
    panel: open && piece && createPortal(
      <div ref={ref} className="sol-more-panel" role="dialog" aria-label={pieceName(piece, nameOf)}
        style={{ left: Math.max(8, Math.min(open.x, window.innerWidth - 268)), top: Math.max(8, Math.min(open.y + 4, window.innerHeight - 308)), width: 260, maxHeight: 300, display: "flex", flexDirection: "column" }}
        onPointerDown={stop} onMouseDown={stop} onClick={stop}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flex: "none", ...(lone ? null : { paddingBottom: 4, borderBottom: "1px solid var(--border)" }) }}>
          <div style={{ lineHeight: 1.35 }}>
            <div style={{ fontWeight: 600, color: "var(--text-bright)" }}>{pieceName(piece, nameOf)}</div>
            <div style={{ color: "var(--text-dim)" }}>{text(piece.v)}{lone ? "" : " total"}, {shareText(piece.v / total)}</div>
          </div>
          {onDrill && !lone && (
            <button type="button" className="sol-more-btn" style={{ marginLeft: "auto", fontSize: 11 }} title="Open these as a chart of their own"
              onClick={() => { setOpen(null); onDrill(piece, nameOf, open.from); }}>Drill In</button>
          )}
        </div>
        {!lone && (
          <div style={{ overflowY: "auto", paddingTop: 4 }}>
            <ItemList key={piece.i} items={() => partsBySize([piece]).map((r) => ({ name: nameOf(r.i), value: text(r.v) }))} />
          </div>
        )}
      </div>,
      document.body,
    ),
  };
}
