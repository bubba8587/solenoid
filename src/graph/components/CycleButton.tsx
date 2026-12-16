import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { stopDragStart } from "../coarse";
import { useEscapeLayer } from "./escapeLayers";
import { isEnter } from "../enterKey";
import "./colType.css";

export interface CycleChoice {
  /** What the button shows for it, and its tile in the flyout. */
  icon: ReactNode;
  name: string;
}

/** How long a press is held before the flyout opens instead of a click cycling. */
const HOLD_MS = 350;
/** A press that travels further than this is a drag, not a hold. */
const SLOP_PX = 6;

/** The type button (`sol-coltype`): a click cycles to the next choice; a press held opens a flyout of every choice
 *  down and to the right, the current one lit, the light following the pointer. Releasing over a choice picks it;
 *  releasing anywhere else leaves the flyout open to click, arrow through or Escape. */
export function CycleButton({ choices, at, onPick, className, title, ariaLabel }: {
  choices: CycleChoice[];
  at: number;
  onPick: (i: number) => void;
  className?: string;
  title?: string;
  ariaLabel?: string;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<DOMRect | null>(null);
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  // The click that ends a press which opened the flyout is not a cycle.
  const held = useRef(false);
  const cur = choices[Math.max(0, at)];

  const clearTimer = () => { if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; } };
  // A release anywhere ends the hold, the button's edge left behind included: the flyout never opens after it.
  const released = useRef<(() => void) | null>(null);
  const endHold = () => {
    clearTimer();
    if (released.current) {
      window.removeEventListener("pointerup", released.current, true);
      window.removeEventListener("pointercancel", released.current, true);
      released.current = null;
    }
  };
  useEffect(() => endHold, []);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`sol-coltype${className ? ` ${className}` : ""}${open ? " sol-coltype--held" : ""}`}
        title={open ? undefined : title}
        aria-label={ariaLabel ?? cur?.name}
        aria-haspopup="listbox"
        aria-expanded={!!open}
        onPointerDown={(e) => {
          stopDragStart(e);
          if (e.button !== 0) return;
          held.current = false;
          start.current = { x: e.clientX, y: e.clientY };
          endHold();
          released.current = endHold;
          window.addEventListener("pointerup", endHold, true);
          window.addEventListener("pointercancel", endHold, true);
          timer.current = window.setTimeout(() => {
            timer.current = null;
            held.current = true;
            if (btn.current) setOpen(btn.current.getBoundingClientRect());
          }, HOLD_MS);
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (s && timer.current !== null && Math.hypot(e.clientX - s.x, e.clientY - s.y) > SLOP_PX) clearTimer();
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => { if (held.current) e.preventDefault(); }}
        onClick={(e) => {
          e.stopPropagation();
          if (held.current) { held.current = false; return; }
          if (choices.length) onPick((Math.max(0, at) + 1) % choices.length);
        }}
      >
        {cur?.icon}
      </button>
      {open && createPortal(
        <CycleFlyout
          anchor={open}
          choices={choices}
          at={Math.max(0, at)}
          pressed={held.current}
          onPick={(i) => { setOpen(null); if (i !== at) onPick(i); btn.current?.focus(); }}
          onClose={() => { setOpen(null); btn.current?.focus(); }}
          button={btn.current}
        />,
        document.body,
      )}
    </>
  );
}

function CycleFlyout({ anchor, choices, at, pressed, onPick, onClose, button }: {
  anchor: DOMRect;
  choices: CycleChoice[];
  at: number;
  pressed: boolean;
  onPick: (i: number) => void;
  onClose: () => void;
  button: HTMLButtonElement | null;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const [lit, setLit] = useState(at);
  useEscapeLayer(true, onClose);
  const [light, setLight] = useState<{ x: number; w: number } | null>(null);
  // The handlers as last rendered, so a parent's re-render while open doesn't re-arm the listeners or steal focus.
  const pick = useRef(onPick);
  const close = useRef(onClose);
  pick.current = onPick;
  close.current = onClose;
  // Kept on screen: flipped left of the right edge, and above the button where it would run off the bottom.
  const [place, setPlace] = useState({ left: anchor.left, top: anchor.bottom + 3 });
  useLayoutEffect(() => {
    const p = panel.current;
    if (!p) return;
    const { width, height } = p.getBoundingClientRect();
    const left = Math.max(4, Math.min(anchor.left, window.innerWidth - width - 4));
    const below = anchor.bottom + 3;
    const top = below + height > window.innerHeight - 4 ? Math.max(4, anchor.top - height - 3) : below;
    setPlace({ left, top });
  }, [anchor]);

  useLayoutEffect(() => {
    const t = tiles.current[lit];
    if (t) setLight({ x: t.offsetLeft, w: t.offsetWidth });
  }, [lit]);

  useEffect(() => {
    panel.current?.focus();
    const tileAt = (x: number, y: number) =>
      tiles.current.findIndex((t) => {
        const r = t?.getBoundingClientRect();
        return !!r && x >= r.left && x <= r.right && y >= r.top - 4 && y <= r.bottom + 4;
      });
    // The press that opened it is still down: the light follows it, and letting go over a choice picks it.
    let down = pressed;
    const move = (e: PointerEvent) => {
      const i = tileAt(e.clientX, e.clientY);
      if (i >= 0) setLit(i);
    };
    const up = (e: PointerEvent) => {
      if (!down) return;
      down = false;
      const i = tileAt(e.clientX, e.clientY);
      if (i >= 0) pick.current(i);
    };
    const outside = (e: PointerEvent) => {
      const n = e.target as Node;
      if (panel.current?.contains(n) || button?.contains(n)) return;
      close.current();
    };
    const blur = () => close.current();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("blur", blur);
    };
  }, [pressed, button]);

  const n = choices.length;
  return (
    <div
      ref={panel}
      className="sol-cycle-flyout"
      role="listbox"
      aria-activedescendant={`sol-cycle-${lit}`}
      tabIndex={-1}
      style={{ left: place.left, top: place.top, ...accentOf(button) }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        if (step) setLit((i) => (i + step + n) % n);
        else if (isEnter(e) || e.key === " ") onPick(lit);
        else if (e.key === "Tab") onClose();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {light && <span className="sol-cycle-flyout__light" style={{ transform: `translateX(${light.x}px)`, width: light.w }} aria-hidden="true" />}
      {choices.map((c, i) => (
        <button
          key={i}
          id={`sol-cycle-${i}`}
          ref={(el) => { tiles.current[i] = el; }}
          type="button"
          role="option"
          aria-selected={i === at}
          tabIndex={-1}
          title={c.name}
          className={`sol-cycle-flyout__tile${i === at ? " sol-cycle-flyout__tile--current" : ""}${i === lit ? " sol-cycle-flyout__tile--lit" : ""}`}
          style={{ animationDelay: `${i * 18}ms` }}
          onClick={() => onPick(i)}
        >
          {c.icon}
        </button>
      ))}
    </div>
  );
}

/** The accent the button wears, which the flyout, portaled to the body, would otherwise lose. */
function accentOf(el: HTMLElement | null): CSSProperties {
  const accent = el ? getComputedStyle(el).getPropertyValue("--node-accent").trim() : "";
  return accent ? ({ "--node-accent": accent } as CSSProperties) : {};
}
